'use client';

import React, { useState, useEffect } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { TodayScreen } from './TodayScreen';
import { DiscoverScreen } from './DiscoverScreen';
import { ProspectsScreen } from './ProspectsScreen';
import { FindDetailsScreen } from './FindDetailsScreen';
import { OutreachScreen } from './OutreachScreen';
import { RepliesInboxScreen } from './RepliesInboxScreen';
import { PipelineScreen } from './PipelineScreen';
import { ActivityScreen } from './ActivityScreen';
import { CampaignsScreen } from './CampaignsScreen';
import { CalendarScreen } from './CalendarScreen';
import { TemplatesScreen } from './TemplatesScreen';
import { SettingsScreen } from './SettingsScreen';
import { BusinessProfileScreen } from './BusinessProfileScreen';
import { AddLeadModal } from './AddLeadModal';
import { startScreenTour } from '@/lib/quarryTour';
import { getFollowUpInfo, isActiveDealStatus } from '@/constants/crmStatus';
import { isActionableDueFollowUp } from '@/constants/sendGuards';
import { hasFlag } from '@/constants/dispositions';
import {
  Search,
  Users,
  Radar,
  Send,
  Kanban,
  LayoutTemplate,
  Settings,
  Sun,
  Moon,
  ChevronRight,
  ChevronDown,
  Target,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Home,
  HelpCircle,
  TrendingUp,
  Check,
  PowerOff,
  MessageSquareReply,
  CalendarClock
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { QuarryLogo } from '@/components/ui/quarry-logo';
import { cn } from '@/lib/utils';

type ScreenId = 'today' | 'calendar' | 'campaigns' | 'discover' | 'prospects' | 'research' | 'replies' | 'followups' | 'outreach' | 'pipeline' | 'activity' | 'templates' | 'settings';

const SCREEN_LABELS: Record<ScreenId, string> = {
  today: 'Home',
  calendar: 'Calendar',
  campaigns: 'Campaigns',
  discover: 'Find Leads · Search Map',
  prospects: 'Find Leads · All Leads',
  research: 'Find Leads · Find Emails',
  replies: 'Messages · Replies',
  followups: 'Messages · Follow-ups',
  outreach: 'Messages · New Message',
  pipeline: 'Results · Deals',
  activity: 'Results · History',
  templates: 'Sample Sites',
  settings: 'Settings'
};

export function QuarryShell() {
  const {
    regionInput,
    category,
    setRegionInput,
    setCategory,
    campaigns,
    activeCampaignId,
    setActiveCampaignId,
    searchResult,
    leads,
    bulkSelectedIds,
    selectAllBulk,
    isOsinting,
    closeResearchModal,
    runBatchOsint,
    previewSyncState,
    cancelPreviewSync,
    siteAuditState,
    cancelSiteAudit,
    bulkEmailState,
    cancelBulkEmail,
    isScanning,
    scanProgress,
    cancelScan,
    realtimeConnected,
    realtimeRevision,
    theme,
    toggleTheme
  } = useQuarry();

  const [screen, setScreen] = useState<ScreenId>('today');
  const [inspectedLeadId, setInspectedLeadId] = useState<string | number | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [showReconnectBanner, setShowReconnectBanner] = useState(false);

  // Only show disconnect banner if SSE stays down >2.5s so normal page loads never flicker
  useEffect(() => {
    if (realtimeConnected) {
      setShowReconnectBanner(false);
      return;
    }
    const timer = setTimeout(() => setShowReconnectBanner(true), 2500);
    return () => clearTimeout(timer);
  }, [realtimeConnected]);
  const [todaySentCount, setTodaySentCount] = useState(0);
  const [companionVersion, setCompanionVersion] = useState<string | null>(null);
  const [campaignMenuOpen, setCampaignMenuOpen] = useState(false);
  const campaignMenuRef = React.useRef<HTMLDivElement | null>(null);
  const [outreachFilterPreset, setOutreachFilterPreset] = useState<{
    filter: 'all' | 'ready' | 'due' | 'replied';
    leadId?: string | number;
    channel?: string;
    campaignId?: string | number | null;
    followUpDate?: string | null;
    seq: number;
  } | null>(null);

  useEffect(() => {
    if (!campaignMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (campaignMenuRef.current && !campaignMenuRef.current.contains(e.target as Node)) {
        setCampaignMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCampaignMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [campaignMenuOpen]);

  useEffect(() => {
    const readDataset = () => {
      const v = document.documentElement?.dataset?.quarryCompanion;
      if (v) setCompanionVersion(v);
    };
    readDataset();
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === 'QUARRY_COMPANION_READY' && e.data?.version) {
        setCompanionVersion(String(e.data.version));
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'QUARRY_COMPANION_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/leads/outreach-history?days=1', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && d?.success && typeof d?.summary?.todayTotal === 'number') {
          setTodaySentCount(d.summary.todayTotal);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [leads, screen, realtimeRevision]);

  type NavEntry = { screen: ScreenId; leadId: string | number | null; campaignId?: number | null };
  const [navCampaignId, setNavCampaignId] = useState<number | null>(null);
  const [settingsTabRequest, setSettingsTabRequest] = useState<{ tab: 'email' | 'autopilot' | 'lead-sources' | 'integrations' | 'performance'; nonce: number; openAddSource?: boolean } | null>(null);
  const [navHistory, setNavHistory] = useState<NavEntry[]>([{ screen: 'today', leadId: null, campaignId: null }]);
  const [navIndex, setNavIndex] = useState(0);
  const navHistoryRef = React.useRef<NavEntry[]>([{ screen: 'today', leadId: null, campaignId: null }]);
  const navIndexRef = React.useRef(0);

  const buildNavUrl = React.useCallback((s: ScreenId, leadId: string | number | null, campaignId: number | null = null) => {
    const params = new URLSearchParams();
    params.set('view', s);
    if (campaignId !== null && campaignId !== undefined) params.set('campaign', String(campaignId));
    if (leadId !== null && leadId !== undefined) params.set('lead', String(leadId));
    return `${window.location.pathname}?${params.toString()}`;
  }, []);

  const navigateTo = React.useCallback((nextScreen: ScreenId, nextLeadId: string | number | null = null, nextCampaignId: number | null = null) => {
    const curHist = navHistoryRef.current;
    const curIdx = navIndexRef.current;
    const current = curHist[curIdx];
    const resolvedCampaignId = nextScreen === 'campaigns' ? nextCampaignId : null;
    setScreen(nextScreen);
    setInspectedLeadId(nextLeadId);
    setNavCampaignId(resolvedCampaignId);

    if (
      current &&
      current.screen === nextScreen &&
      String(current.leadId ?? '') === String(nextLeadId ?? '') &&
      String(current.campaignId ?? '') === String(resolvedCampaignId ?? '')
    ) {
      return;
    }

    const updated = [...curHist.slice(0, curIdx + 1), { screen: nextScreen, leadId: nextLeadId, campaignId: resolvedCampaignId }];
    const nextIdx = updated.length - 1;
    navHistoryRef.current = updated;
    navIndexRef.current = nextIdx;
    setNavHistory(updated);
    setNavIndex(nextIdx);

    try {
      window.history.pushState(
        { quarryNav: true, index: nextIdx, screen: nextScreen, leadId: nextLeadId, campaignId: resolvedCampaignId },
        '',
        buildNavUrl(nextScreen, nextLeadId, resolvedCampaignId)
      );
    } catch {}
  }, [buildNavUrl]);

  const openResearchForIds = React.useCallback((ids: Array<string | number>) => {
    if (Array.isArray(ids) && ids.length > 0) {
      selectAllBulk(ids);
    }
    if (!isOsinting) {
      closeResearchModal();
    }
    navigateTo('research', null);
  }, [selectAllBulk, isOsinting, closeResearchModal, navigateTo]);

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navHistory.length - 1;

  const goBack = React.useCallback(() => {
    const curIdx = navIndexRef.current;
    if (curIdx <= 0) return;
    const targetIdx = curIdx - 1;
    const entry = navHistoryRef.current[targetIdx];
    if (!entry) return;
    navIndexRef.current = targetIdx;
    setNavIndex(targetIdx);
    setScreen(entry.screen);
    setInspectedLeadId(entry.leadId);
    setNavCampaignId(entry.campaignId ?? null);
    try {
      window.history.replaceState({ quarryNav: true, index: targetIdx, ...entry }, '', buildNavUrl(entry.screen, entry.leadId, entry.campaignId ?? null));
    } catch {}
  }, [buildNavUrl]);

  const goForward = React.useCallback(() => {
    const curIdx = navIndexRef.current;
    const curHist = navHistoryRef.current;
    if (curIdx >= curHist.length - 1) return;
    const targetIdx = curIdx + 1;
    const entry = curHist[targetIdx];
    if (!entry) return;
    navIndexRef.current = targetIdx;
    setNavIndex(targetIdx);
    setScreen(entry.screen);
    setInspectedLeadId(entry.leadId);
    setNavCampaignId(entry.campaignId ?? null);
    try {
      window.history.replaceState({ quarryNav: true, index: targetIdx, ...entry }, '', buildNavUrl(entry.screen, entry.leadId, entry.campaignId ?? null));
    } catch {}
  }, [buildNavUrl]);

  // Restore URL view/lead/campaign on mount & sync browser Back/Forward (popstate) + Alt+Left/Right
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const v = params.get('view') as ScreenId | null;
      const l = params.get('lead');
      const cParam = params.get('campaign');
      const cId = cParam && /^\d+$/.test(cParam) ? Number(cParam) : null;
      if (v && v in SCREEN_LABELS) {
        const initEntry: NavEntry = { screen: v, leadId: l || null, campaignId: v === 'campaigns' ? cId : null };
        navHistoryRef.current = [initEntry];
        navIndexRef.current = 0;
        setScreen(v);
        setInspectedLeadId(l || null);
        setNavCampaignId(v === 'campaigns' ? cId : null);
        setNavHistory([initEntry]);
        setNavIndex(0);
      }
      window.history.replaceState(
        { quarryNav: true, index: 0, screen: v && v in SCREEN_LABELS ? v : 'today', leadId: l || null, campaignId: v === 'campaigns' ? cId : null },
        '',
        window.location.href
      );
    } catch {}

    const onPopState = (e: PopStateEvent) => {
      if (e.state?.quarryNav && e.state.screen) {
        setScreen(e.state.screen);
        setInspectedLeadId(e.state.leadId ?? null);
        setNavCampaignId(e.state.campaignId ?? null);
        if (typeof e.state.index === 'number') {
          navIndexRef.current = e.state.index;
          setNavIndex(e.state.index);
        }
      } else {
        const params = new URLSearchParams(window.location.search);
        const v = params.get('view') as ScreenId | null;
        if (v && v in SCREEN_LABELS) {
          const cParam = params.get('campaign');
          const cId = v === 'campaigns' && cParam && /^\d+$/.test(cParam) ? Number(cParam) : null;
          setScreen(v);
          setInspectedLeadId(params.get('lead') || null);
          setNavCampaignId(cId);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onAltNav = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener('keydown', onAltNav);
    const onQuarryNav = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || !detail.screen) return;
      if (detail.screen in SCREEN_LABELS) {
        navigateTo(detail.screen as ScreenId, detail.leadId ?? null);
      }
    };
    window.addEventListener('quarry:navigate', onQuarryNav);
    return () => {
      window.removeEventListener('keydown', onAltNav);
      window.removeEventListener('quarry:navigate', onQuarryNav);
    };
  }, [goBack, goForward, navigateTo]);

  // Restore saved sidebar state after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      if (localStorage.getItem('quarry_sidebar_collapsed') === '1') setSidebarCollapsed(true);
    } catch {}
  }, []);

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('quarry_sidebar_collapsed', next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);

  // Ctrl+B / Cmd+B toggles the sidebar (same shortcut as VS Code, Notion, Slack)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSidebar]);

  const inspectedLead = inspectedLeadId != null
    ? (searchResult?.businesses.find(b => String(b.id) === String(inspectedLeadId))
      || leads.find(b => String(b.id) === String(inspectedLeadId))
      || null)
    : null;
  const [templateCount, setTemplateCount] = useState(0);

  useEffect(() => {
    fetch('/api/templates')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (Array.isArray(d?.nicheTemplates)) setTemplateCount(d.nicheTemplates.length);
        else if (Array.isArray(d?.templates)) setTemplateCount(d.templates.length);
      })
      .catch(() => {});
  }, []);

  const triggerCmdK = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  };

  const discoverCount = searchResult?.businesses.length || 0;
  const prospectsCount = leads.length || discoverCount;
  const activeDealsCount = leads.filter(l => isActiveDealStatus(l.status)).length;
  const queueCount = bulkSelectedIds.size;
  const activeCampaignObj = campaigns.find(c => Number(c.id) === Number(activeCampaignId)) || null;
  const isLeadsGroup = screen === 'discover' || screen === 'prospects' || screen === 'research';
  const isOutreachGroup = screen === 'replies' || screen === 'followups' || screen === 'outreach';
  const isResultsGroup = screen === 'pipeline' || screen === 'activity';

  const globalRepliedCount = leads.filter(l => l.status === 'replied' || l.status === 'negotiating').length;
  const globalDueCount = leads.filter(l => isActionableDueFollowUp(l)).length;

  const openOutreachWithFilter = React.useCallback((filter: 'all' | 'ready' | 'due' | 'replied') => {
    if (filter === 'replied') {
      navigateTo('replies', null);
      return;
    }
    if (filter === 'due') {
      navigateTo('followups', null);
      return;
    }
    setOutreachFilterPreset(prev => ({ filter, seq: (prev?.seq || 0) + 1 }));
    navigateTo('outreach', null);
  }, [navigateTo]);

  const openOutreachLead = React.useCallback((leadId: string | number, ch?: string) => {
    setOutreachFilterPreset(prev => ({ filter: 'all', leadId, channel: ch, seq: (prev?.seq || 0) + 1 }));
    navigateTo('outreach', null);
  }, [navigateTo]);

  const openFollowUpsWithPreset = React.useCallback((opts?: { campaignId?: number | null; date?: string | null }) => {
    setOutreachFilterPreset(prev => ({
      filter: 'due',
      campaignId: opts?.campaignId ?? 'all',
      followUpDate: opts?.date ?? null,
      seq: (prev?.seq || 0) + 1,
    }));
    navigateTo('followups', null);
  }, [navigateTo]);

  const openCampaignOutreach = React.useCallback((campaignId: number) => {
    setActiveCampaignId(campaignId);
    setOutreachFilterPreset(prev => ({ filter: 'all', campaignId, followUpDate: null, seq: (prev?.seq || 0) + 1 }));
    navigateTo('outreach', null);
  }, [navigateTo, setActiveCampaignId]);

  return (
    <div className="q-app h-screen w-screen overflow-hidden flex p-3 gap-3">
      {/* LEFT FLOATING DOCK ISLAND (62px icon dock / 224px expanded) */}
      <aside
        className={cn(
          'shrink-0 flex flex-col justify-between py-4 overflow-visible transition-[width] duration-200 ease-out relative z-[1150] rounded-[16px] q-glass',
          sidebarCollapsed ? 'w-[62px] px-2' : 'w-[224px] px-3'
        )}
      >
        <div>
          {/* Workspace Header + Clickable Campaign Switcher */}
          <div
            ref={campaignMenuRef}
            data-tour="campaign-switcher"
            className="pb-3 mb-3 relative border-b border-[var(--q-border)]"
          >
            <button
              type="button"
              onClick={() => setCampaignMenuOpen(prev => !prev)}
              title={activeCampaignObj ? `Active campaign: ${activeCampaignObj.name} (click to switch)` : 'All businesses (click to switch)'}
              className={cn(
                'w-full py-1.5 rounded-lg flex items-center gap-2 transition-colors hover:bg-[var(--q-card)] cursor-pointer',
                sidebarCollapsed ? 'justify-center px-0' : 'px-2 justify-between'
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <QuarryLogo size={28} className="shrink-0 shadow-xs rounded-lg" />
                <div className={cn('min-w-0 text-left', sidebarCollapsed && 'hidden')}>
                  <div className="text-[13px] font-semibold tracking-tight truncate text-[var(--q-ink)]">
                    Quarry
                  </div>
                  <div className="text-[11px] truncate text-[var(--q-muted)] flex items-center gap-1.5">
                    {activeCampaignObj && <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-brand)] shrink-0" />}
                    <span className="truncate">
                      {activeCampaignObj ? activeCampaignObj.name : 'All businesses'}
                    </span>
                  </div>
                </div>
              </div>
              {!sidebarCollapsed && (
                <ChevronDown
                  className={cn('w-3.5 h-3.5 shrink-0 transition-transform text-[var(--q-muted)]', campaignMenuOpen && 'rotate-180')}
                />
              )}
            </button>

            {campaignMenuOpen && (
              <Card className="absolute left-0 top-full mt-2 w-[256px] p-2 rounded-[16px] q-glass q-sheet-enter z-[1300] space-y-1 border-[var(--q-border-strong)]">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--q-muted)]">
                  Switch Campaign
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCampaignId(null);
                    setCampaignMenuOpen(false);
                    toast.info('Showing all leads across Quarry');
                  }}
                  className={cn(
                    'w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer',
                    activeCampaignId === null
                      ? 'bg-[var(--q-surface)] text-[var(--q-ink)] font-semibold'
                      : 'text-[var(--q-body)] hover:bg-[var(--q-surface)]/70'
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                      <PowerOff className="w-3 h-3" />
                    </span>
                    <span className="truncate">All Leads (No filter)</span>
                  </span>
                  {activeCampaignId === null && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--q-ink)]" />}
                </button>

                {campaigns.length > 0 && (
                  <div className="max-h-56 overflow-y-auto space-y-0.5 pt-0.5 border-t border-[var(--q-border)]/60 mt-1">
                    {campaigns.map(c => {
                      const isCur = Number(activeCampaignId) === Number(c.id);
                      const mono = String(c.name || '?').trim().slice(0, 2).toUpperCase();
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setActiveCampaignId(c.id);
                            if (c.location) setRegionInput(c.location);
                            if (c.niche) setCategory(c.niche);
                            setCampaignMenuOpen(false);
                            toast.success(`Switched to ${c.name}`);
                          }}
                          className={cn(
                            'w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer',
                            isCur
                              ? 'bg-[var(--q-surface)] text-[var(--q-ink)]'
                              : 'text-[var(--q-ink)] hover:bg-[var(--q-surface)]/65'
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                'w-6 h-6 rounded-md flex items-center justify-center text-[9.5px] font-bold shrink-0 border',
                                isCur
                                  ? 'bg-[var(--q-cta-bg)] text-[var(--q-cta-fg)] border-transparent'
                                  : 'bg-[var(--q-surface)] text-[var(--q-muted)] border-[var(--q-border)]'
                              )}
                            >
                              {mono}
                            </span>
                            <div className="min-w-0">
                              <div className={cn('truncate', isCur ? 'font-semibold' : 'font-medium')}>{c.name}</div>
                              {(c.location || c.niche) && (
                                <div className="text-[10px] truncate text-[var(--q-muted)]">
                                  {[c.location, c.niche].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </div>
                          </div>
                          {isCur && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--q-ink)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="pt-1 mt-1 border-t border-[var(--q-border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setCampaignMenuOpen(false);
                      navigateTo('campaigns', null);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded-md text-xs font-medium flex items-center gap-2 transition-colors text-[var(--q-muted)] hover:bg-[var(--q-surface)] hover:text-[var(--q-ink)] cursor-pointer"
                  >
                    <Target className="w-3.5 h-3.5" />
                    <span>Manage all campaigns</span>
                  </button>
                </div>
              </Card>
            )}
          </div>

          {/* Compact Sidebar Search (Linkd.sh pattern) */}
          <div className={cn('mb-3', sidebarCollapsed && 'flex justify-center')}>
            <button
              type="button"
              onClick={triggerCmdK}
              title="Search leads, campaigns, and actions (Ctrl+K)"
              className={cn(
                'h-8 rounded-lg text-xs flex items-center transition-colors border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-muted)] hover:bg-[var(--q-hover)] hover:text-[var(--q-ink)] cursor-pointer',
                sidebarCollapsed ? 'w-9 justify-center px-0' : 'w-full justify-between px-2.5'
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search className="w-3.5 h-3.5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">Search...</span>}
              </span>
              {!sidebarCollapsed && (
                <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--q-muted-bg)] text-[var(--q-muted)]">
                  Ctrl+K
                </kbd>
              )}
            </button>
          </div>

          {/* PRIMARY NAVIGATION */}
          <div data-tour="sidebar-nav">
            <div className={cn('px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--q-muted)]', sidebarCollapsed && 'hidden')}>
              Menu
            </div>
            {[
              {
                id: 'today',
                label: 'Home',
                icon: Home,
                active: screen === 'today',
                onClick: () => navigateTo('today', null)
              },
              {
                id: 'leads',
                label: 'Find Leads',
                icon: Users,
                active: isLeadsGroup,
                onClick: () => navigateTo('discover', null)
              },
              {
                id: 'outreach',
                label: 'Messages',
                icon: Send,
                replyCount: globalRepliedCount > 0 ? globalRepliedCount : undefined,
                active: isOutreachGroup,
                onClick: () => navigateTo(globalRepliedCount > 0 ? 'replies' : (globalDueCount > 0 ? 'followups' : 'outreach'), null)
              },
              {
                id: 'results',
                label: 'Results',
                icon: TrendingUp,
                active: isResultsGroup,
                onClick: () => navigateTo('activity', null)
              }
            ].map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={
                    sidebarCollapsed
                      ? (item.replyCount ? `${item.label} (${item.replyCount} replies)` : item.label)
                      : (item.replyCount ? `${item.replyCount} replies waiting` : undefined)
                  }
                  aria-label={item.replyCount ? `${item.label} (${item.replyCount} replies)` : item.label}
                  className={cn(
                    'relative w-full flex items-center py-2 rounded-[11px] text-[12.5px] mb-1 transition-all border cursor-pointer',
                    sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-2.5',
                    item.active
                      ? 'bg-[var(--q-accent-soft)] border-[var(--q-accent-border)] text-[var(--q-accent)] font-semibold'
                      : 'bg-transparent border-transparent text-[var(--q-muted)] font-medium hover:bg-[var(--q-hover)] hover:text-[var(--q-ink)]'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={cn(sidebarCollapsed ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5', item.active ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')} />
                    {!sidebarCollapsed && <span>{item.label}</span>}
                  </span>
                  {sidebarCollapsed && item.replyCount !== undefined && (
                    <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-[var(--q-accent)] ring-2 ring-[var(--q-card)]" />
                  )}
                  {!sidebarCollapsed && item.replyCount !== undefined && (
                    <span className="text-[10.5px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full bg-[var(--q-accent-soft)] text-[var(--q-accent)]">
                      {item.replyCount.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Secondary Section */}
          <div className={cn('px-2 mt-5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--q-muted)]', sidebarCollapsed && 'hidden')}>
            Manage
          </div>
          {sidebarCollapsed && <div className="my-2 mx-2 border-t border-[var(--q-border)]" />}
          {[
            { id: 'campaigns', label: 'Campaigns', icon: Target, badge: campaigns.length > 0 ? String(campaigns.length) : undefined },
            { id: 'calendar', label: 'Calendar', icon: CalendarDays },
            { id: 'templates', label: 'Sample Sites', icon: LayoutTemplate }
          ].map(item => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id as ScreenId, null)}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={cn(
                  'w-full flex items-center py-2 rounded-[11px] text-[12.5px] mb-1 transition-all border cursor-pointer',
                  sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-2.5',
                  active
                    ? 'bg-[var(--q-accent-soft)] border-[var(--q-accent-border)] text-[var(--q-accent)] font-semibold'
                    : 'bg-transparent border-transparent text-[var(--q-muted)] font-medium hover:bg-[var(--q-hover)] hover:text-[var(--q-ink)]'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={cn(sidebarCollapsed ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5', active ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.badge && (
                  <span className={cn('text-[11px] tabular-nums', active ? 'text-[var(--q-accent)] font-semibold' : 'text-[var(--q-muted)]')}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Pinned Bottom Utilities (Settings + Help + Version) */}
        <div className="space-y-1 pt-2 border-t border-[var(--q-border)]">
          <button
            type="button"
            onClick={() => navigateTo('settings', null)}
            title={
              companionVersion
                ? `Settings (Companion v${companionVersion} connected)`
                : (sidebarCollapsed ? 'Settings' : (realtimeConnected ? 'Settings (sync active)' : 'Settings (reconnecting...)'))
            }
            aria-label="Settings"
            className={cn(
              'w-full flex items-center py-2 rounded-[11px] text-[12.5px] transition-all border cursor-pointer',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
              screen === 'settings'
                ? 'bg-[var(--q-accent-soft)] border-[var(--q-accent-border)] text-[var(--q-accent)] font-semibold'
                : 'bg-transparent border-transparent text-[var(--q-muted)] font-medium hover:bg-[var(--q-hover)] hover:text-[var(--q-ink)]'
            )}
          >
            <Settings className={cn(sidebarCollapsed ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5', screen === 'settings' ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')} />
            {!sidebarCollapsed && <span>Settings</span>}
          </button>

          <button
            type="button"
            data-tour="guide-btn"
            onClick={() => startScreenTour(screen === 'replies' || screen === 'followups' ? 'outreach' : screen === 'calendar' ? 'campaigns' : screen)}
            title="Launch an interactive step-by-step tour of this screen"
            aria-label="Guide me"
            className={cn(
              'w-full flex items-center py-1.5 rounded-lg text-[12.5px] font-medium transition-colors border border-transparent cursor-pointer text-[var(--q-muted)] hover:bg-[var(--q-hover)]/70 hover:text-[var(--q-ink)]',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
            )}
          >
            <HelpCircle className={cn(sidebarCollapsed ? 'w-4 h-4' : 'w-3.5 h-3.5', 'text-[var(--q-muted)]')} />
            {!sidebarCollapsed && <span>Guide me</span>}
          </button>

          <div
            className={cn(
              'pt-2 flex items-center text-[11px] text-[var(--q-muted)]',
              sidebarCollapsed ? 'justify-center' : 'px-2.5 justify-between'
            )}
          >
            {sidebarCollapsed ? (
              <span className="font-mono">v2</span>
            ) : (
              <>
                <span>Quarry OS</span>
                <span className="font-mono">v2</span>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* MAIN FLOATING ISLAND SHELL */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden rounded-[16px] bg-[var(--q-card)] border border-[var(--q-border)]">
        {/* CALM 56px LIQUID GLASS TOPBAR */}
        <header className="h-[56px] shrink-0 px-6 flex items-center justify-between gap-4 relative z-[1100] q-glass rounded-t-[16px] border-x-0 border-t-0">
          <div className="flex items-center gap-1 text-xs">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)'}
              aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
              aria-pressed={sidebarCollapsed}
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </Button>

            <div className="w-px h-4 bg-[var(--q-border)] mx-1" />

            <Button
              variant="ghost"
              size="icon"
              disabled={!canGoBack}
              onClick={goBack}
              title="Go back (Alt+Left)"
              aria-label="Go back"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={!canGoForward}
              onClick={goForward}
              title="Go forward (Alt+Right)"
              aria-label="Go forward"
              className="h-7 w-7 mr-1.5 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>

            <button
              type="button"
              onClick={() => navigateTo('today', null)}
              className="hover:underline text-[var(--q-muted)] cursor-pointer"
            >
              Quarry
            </button>
            <span className="text-[var(--q-border-strong)] px-1">/</span>
            <button
              type="button"
              onClick={() => navigateTo(screen, null)}
              className={cn('cursor-pointer', inspectedLead ? 'hover:underline text-[var(--q-muted)]' : 'font-semibold text-[var(--q-ink)]')}
            >
              {SCREEN_LABELS[screen]}
            </button>
            {inspectedLead && (
              <>
                <span className="text-[var(--q-border-strong)] px-1">/</span>
                <span className="font-semibold truncate max-w-[260px] text-[var(--q-ink)]">
                  {inspectedLead.business_name}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
              aria-label="Toggle theme"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </Button>
          </div>
        </header>

        {showReconnectBanner && (
          <div className="shrink-0 px-6 py-2 flex items-center justify-between gap-3 text-xs border-b bg-[var(--q-warn-soft)] border-[var(--q-warn-border)] text-[var(--q-ink)]">
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="w-2 h-2 rounded-full bg-[var(--q-warn)] animate-pulse shrink-0" />
              Quarry server disconnected (port 5000). Reconnecting...
            </span>
            <Button variant="outline" size="xs" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        )}

        {/* ACTIVE SCREEN BODY */}
        <main className="flex-1 overflow-y-auto px-6 py-5">
          {inspectedLead ? (
            <BusinessProfileScreen
              business={inspectedLead}
              backLabel={SCREEN_LABELS[screen]}
              onBack={() => (canGoBack ? goBack() : navigateTo(screen, null))}
              onGoToResearch={() => openResearchForIds([inspectedLead.id])}
              onGoToOutreach={() => navigateTo('outreach', null)}
            />
          ) : (
            <>
              {/* Unified Leads Sub-Tab Bar */}
              {isLeadsGroup && (
                <div
                  data-tour="leads-subtabs"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--q-border)]"
                >
                  <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[var(--q-surface)] border border-[var(--q-border)]">
                    {[
                      { id: 'discover' as const, label: 'Search Map', icon: Search, count: discoverCount > 0 ? discoverCount : undefined },
                      { id: 'prospects' as const, label: 'All Leads', icon: Users, count: prospectsCount },
                      { id: 'research' as const, label: 'Find Emails', icon: Radar, count: queueCount > 0 ? queueCount : undefined }
                    ].map(tab => {
                      const Icon = tab.icon;
                      const active = screen === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => navigateTo(tab.id, null)}
                          className={cn(
                            'h-8 px-3 rounded-[7px] text-xs inline-flex items-center gap-1.5 transition-colors border cursor-pointer',
                            active
                              ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] font-semibold shadow-xs'
                              : 'bg-transparent text-[var(--q-muted)] border-transparent font-medium hover:text-[var(--q-ink)]'
                          )}
                        >
                          <Icon className={cn('w-3.5 h-3.5', active ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')} />
                          <span>{tab.label}</span>
                          {tab.count !== undefined && (
                            <span className="text-[11px] font-medium tabular-nums text-[var(--q-muted)]">
                              {tab.count.toLocaleString()}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] hidden md:inline text-[var(--q-muted)]">
                    Search a city, review your leads, find emails, then send in Messages
                  </span>
                </div>
              )}

              {/* Unified Messages Sub-Tab Bar */}
              {isOutreachGroup && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--q-border)]">
                  <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[var(--q-surface)] border border-[var(--q-border)]">
                    {[
                      { id: 'replies' as const, label: 'Replies', icon: MessageSquareReply, count: globalRepliedCount, iconClass: 'text-[var(--q-accent)]', countClass: 'text-[var(--q-accent)] font-semibold' },
                      { id: 'followups' as const, label: 'Follow-ups', icon: CalendarClock, count: globalDueCount, iconClass: 'text-[var(--q-warn)]', countClass: 'text-[var(--q-muted)]' },
                      { id: 'outreach' as const, label: 'New Message', icon: Send, count: queueCount > 0 ? queueCount : undefined, iconClass: 'text-[var(--q-accent)]', countClass: 'text-[var(--q-muted)]' }
                    ].map(tab => {
                      const Icon = tab.icon;
                      const active = screen === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => navigateTo(tab.id, null)}
                          className={cn(
                            'h-8 px-3 rounded-[7px] text-xs inline-flex items-center gap-1.5 transition-colors border cursor-pointer',
                            active
                              ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] font-semibold shadow-xs'
                              : 'bg-transparent text-[var(--q-muted)] border-transparent font-medium hover:text-[var(--q-ink)]'
                          )}
                        >
                          <Icon className={cn('w-3.5 h-3.5', active ? tab.iconClass : 'text-[var(--q-muted)]')} />
                          <span>{tab.label}</span>
                          {tab.count !== undefined && tab.count > 0 && (
                            <span className={cn('text-[11px] font-medium tabular-nums', tab.countClass)}>
                              {tab.count.toLocaleString()}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Unified Results Sub-Tab Bar */}
              {isResultsGroup && (
                <div
                  data-tour="results-subtabs"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--q-border)]"
                >
                  <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[var(--q-surface)] border border-[var(--q-border)]">
                    {[
                      { id: 'activity' as const, label: 'History', icon: CalendarDays, count: todaySentCount },
                      { id: 'pipeline' as const, label: 'Deals', icon: Kanban, count: activeDealsCount }
                    ].map(tab => {
                      const Icon = tab.icon;
                      const active = screen === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => navigateTo(tab.id, null)}
                          className={cn(
                            'h-8 px-3 rounded-[7px] text-xs inline-flex items-center gap-1.5 transition-colors border cursor-pointer',
                            active
                              ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] font-semibold shadow-xs'
                              : 'bg-transparent text-[var(--q-muted)] border-transparent font-medium hover:text-[var(--q-ink)]'
                          )}
                        >
                          <Icon className={cn('w-3.5 h-3.5', active ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')} />
                          <span>{tab.label}</span>
                          {tab.count !== undefined && (
                            <span className="text-[11px] font-medium tabular-nums text-[var(--q-muted)]">
                              {tab.count.toLocaleString()}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {screen === 'today' && (
                <TodayScreen
                  companionVersion={companionVersion}
                  todaySentCount={todaySentCount}
                  onOpenOutreachWithFilter={openOutreachWithFilter}
                  onOpenLeadsStep={(step) => navigateTo(step, null)}
                  onOpenResultsTab={(tab) => navigateTo(tab, null)}
                  onOpenCampaigns={() => navigateTo('campaigns', null)}
                  onOpenSettings={() => navigateTo('settings', null)}
                  onOpenTemplates={() => navigateTo('templates', null)}
                  onInspectLead={(b) => navigateTo('today', b.id)}
                />
              )}
              {screen === 'calendar' && (
                <CalendarScreen
                  onOpenCampaign={(id) => navigateTo('campaigns', null, id)}
                  onOpenCampaignOutreach={openCampaignOutreach}
                  onOpenFollowUps={openFollowUpsWithPreset}
                  onOpenActivity={() => navigateTo('activity', null)}
                />
              )}
              {screen === 'campaigns' && (
                <CampaignsScreen
                  selectedCampaignId={navCampaignId}
                  onSelectCampaign={(id) => navigateTo('campaigns', null, id)}
                  onGoToDiscover={() => navigateTo('discover', null)}
                  onOpenCampaignProspects={() => navigateTo('prospects', null)}
                  onOpenActivity={() => navigateTo('activity', null)}
                  onInspectLead={(id) => navigateTo('campaigns', id, navCampaignId)}
                  onOpenLeadInOutreach={openOutreachLead}
                  onOpenDueInOutreach={() => openOutreachWithFilter('due')}
                  onBulkResearch={(ids) => openResearchForIds(ids)}
                  onBulkOutreach={() => navigateTo('outreach', null)}
                />
              )}
              {screen === 'discover' && (
                <DiscoverScreen
                  onInspect={(b) => navigateTo('discover', b.id)}
                  onOpenAddLead={() => setIsAddModalOpen(true)}
                  onBulkResearch={(ids) => openResearchForIds(ids)}
                  onBulkOutreach={() => navigateTo('outreach', null)}
                  onAddCustomSource={() => {
                    setSettingsTabRequest({ tab: 'lead-sources', nonce: Date.now(), openAddSource: true });
                    navigateTo('settings', null);
                  }}
                />
              )}
              {screen === 'prospects' && (
                <ProspectsScreen
                  onInspect={(b) => navigateTo('prospects', b.id)}
                  onGoToDiscover={() => navigateTo('discover', null)}
                  onBulkResearch={(ids) => openResearchForIds(ids)}
                  onBulkOutreach={() => navigateTo('outreach', null)}
                />
              )}
              {screen === 'research' && (
                <FindDetailsScreen
                  onGoToOutreach={(leadId) => (leadId != null ? openOutreachLead(leadId) : navigateTo('outreach', null))}
                />
              )}
              {screen === 'replies' && (
                <RepliesInboxScreen
                  onInspect={(b) => navigateTo('replies', b.id)}
                  onOpenInOutreach={openOutreachLead}
                />
              )}
              {screen === 'followups' && (
                <OutreachScreen
                  key="followups"
                  mode="followups"
                  onInspect={(b) => navigateTo('followups', b.id)}
                  onEditTemplates={() => navigateTo('templates', null)}
                  filterPreset={outreachFilterPreset}
                />
              )}
              {screen === 'outreach' && (
                <OutreachScreen
                  key="outreach"
                  mode="outreach"
                  onInspect={(b) => navigateTo('outreach', b.id)}
                  onEditTemplates={() => navigateTo('templates', null)}
                  filterPreset={outreachFilterPreset}
                />
              )}
              {screen === 'pipeline' && <PipelineScreen onInspect={(b) => navigateTo('pipeline', b.id)} />}
              {screen === 'activity' && <ActivityScreen onInspectLeadId={(id) => navigateTo('activity', id)} />}
              {screen === 'templates' && <TemplatesScreen onUseTemplate={() => navigateTo('outreach', null)} />}
              {screen === 'settings' && (
                <SettingsScreen
                  initialTab={settingsTabRequest?.tab}
                  initialTabNonce={settingsTabRequest?.nonce}
                  openAddSourceOnMount={settingsTabRequest?.openAddSource}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* ADD LEAD MODAL */}
      <AddLeadModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      {/* NON-BLOCKING BACKGROUND JOB PROGRESS STACK (Map Scan, Bulk Email, Preview Sync & Website Audits) */}
      {((isScanning && scanProgress && screen !== 'discover') || bulkEmailState?.active || previewSyncState?.active || siteAuditState?.active) && (
        <div className="fixed bottom-5 right-5 z-[1200] flex flex-col gap-2.5 w-[330px] pointer-events-none">
          {isScanning && scanProgress && screen !== 'discover' && (
            <Card className="p-4 rounded-[16px] q-glass q-toast-enter pointer-events-auto space-y-2 border-[var(--q-border-strong)]">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo('discover', null)}
                  className="min-w-0 text-left flex-1 hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                    {scanProgress.wholeCity ? 'Whole City Sweep' : 'Scanning Maps'}: {scanProgress.keyword} in {scanProgress.city}
                  </div>
                  <div className="text-[11px] truncate text-[var(--q-muted)]">
                    <span className="text-[var(--q-ok)]">{scanProgress.uniqueBusinesses || scanProgress.placesHarvested} raw found</span>
                    {' · '}
                    {scanProgress.elapsedSeconds}s
                    {' · '}
                    {Math.min(99, Math.round(scanProgress.percent))}%
                  </div>
                  <div className="text-[10px] truncate mt-0.5 text-[var(--q-muted)]">
                    {(scanProgress.status === 'deduplicating' || scanProgress.status === 'saving')
                      ? 'Finalizing & saving leads...'
                      : scanProgress.currentSubRegion}
                  </div>
                </button>
                <Button variant="destructive" size="xs" onClick={cancelScan} className="shrink-0">
                  Stop
                </Button>
              </div>
              <Progress value={Math.max(6, Math.min(98, Math.round(scanProgress.percent)))} indicatorClassName="bg-[var(--q-accent)]" />
            </Card>
          )}
          {bulkEmailState?.active && (
            <Card className="p-4 rounded-[16px] q-glass q-toast-enter pointer-events-auto space-y-2 border-[var(--q-border-strong)]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                    {bulkEmailState.label}
                  </div>
                  <div className="text-[11px] truncate text-[var(--q-muted)]">
                    {bulkEmailState.completed} / {bulkEmailState.total} ({Math.round((bulkEmailState.completed / Math.max(1, bulkEmailState.total)) * 100)}%)
                    {' · '}
                    <span className="text-[var(--q-ok)]">{bulkEmailState.sentCount} sent</span>
                    {bulkEmailState.skippedCount > 0 ? ` · ${bulkEmailState.skippedCount} skipped` : ''}
                    {bulkEmailState.failedCount > 0 ? (
                      <>
                        {' · '}
                        <span className="text-[var(--q-danger)]">{bulkEmailState.failedCount} failed</span>
                      </>
                    ) : ''}
                  </div>
                  {bulkEmailState.currentBusiness && (
                    <div className="text-[10px] truncate mt-0.5 text-[var(--q-muted)]">
                      {bulkEmailState.currentBusiness}
                    </div>
                  )}
                </div>
                <Button variant="destructive" size="xs" onClick={cancelBulkEmail} className="shrink-0">
                  Stop
                </Button>
              </div>
              <Progress
                value={Math.max(4, Math.round((bulkEmailState.completed / Math.max(1, bulkEmailState.total)) * 100))}
                indicatorClassName="bg-[var(--q-ok)]"
              />
            </Card>
          )}

          {siteAuditState?.active && (
            <Card className="p-4 rounded-[16px] q-glass q-toast-enter pointer-events-auto space-y-2 border-[var(--q-border-strong)]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                    {siteAuditState.label}
                  </div>
                  <div className="text-[11px] truncate text-[var(--q-muted)]">
                    {siteAuditState.completed} / {siteAuditState.total} ({Math.round((siteAuditState.completed / Math.max(1, siteAuditState.total)) * 100)}%)
                    {' · '}
                    <span className="text-[var(--q-danger)]">{siteAuditState.weakCount} weak</span>
                    {' · '}
                    <span className="text-[var(--q-ok)]">{siteAuditState.healthyCount} ok</span>
                  </div>
                  {siteAuditState.currentBusiness && (
                    <div className="text-[10px] truncate mt-0.5 text-[var(--q-muted)]">
                      {siteAuditState.currentBusiness}
                    </div>
                  )}
                </div>
                <Button variant="destructive" size="xs" onClick={cancelSiteAudit} className="shrink-0">
                  Stop
                </Button>
              </div>
              <Progress
                value={Math.max(4, Math.round((siteAuditState.completed / Math.max(1, siteAuditState.total)) * 100))}
                indicatorClassName="bg-orange-400"
              />
            </Card>
          )}

          {previewSyncState?.active && (
            <Card className="p-4 rounded-[16px] q-glass q-toast-enter pointer-events-auto space-y-2 border-[var(--q-border-strong)]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                    {previewSyncState.label}
                  </div>
                  <div className="text-[11px] truncate text-[var(--q-muted)]">
                    {previewSyncState.completed} / {previewSyncState.total} ({Math.round((previewSyncState.completed / Math.max(1, previewSyncState.total)) * 100)}%)
                    {' · '}
                    <span className="text-[var(--q-ok)]">{previewSyncState.generatedCount} ready</span>
                  </div>
                  {previewSyncState.currentBusiness && (
                    <div className="text-[10px] truncate mt-0.5 text-[var(--q-muted)]">
                      {previewSyncState.currentBusiness}
                    </div>
                  )}
                </div>
                <Button variant="destructive" size="xs" onClick={cancelPreviewSync} className="shrink-0">
                  Stop
                </Button>
              </div>
              <Progress
                value={Math.max(4, Math.round((previewSyncState.completed / Math.max(1, previewSyncState.total)) * 100))}
                indicatorClassName="bg-[var(--q-accent)]"
              />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
