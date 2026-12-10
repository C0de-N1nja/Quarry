'use client';

import React, { useState, useEffect } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { DiscoverScreen } from './DiscoverScreen';
import { ProspectsScreen } from './ProspectsScreen';
import { FindDetailsScreen } from './FindDetailsScreen';
import { OutreachScreen } from './OutreachScreen';
import { PipelineScreen } from './PipelineScreen';
import { CampaignsScreen } from './CampaignsScreen';
import { TemplatesScreen } from './TemplatesScreen';
import { SettingsScreen } from './SettingsScreen';
import { BusinessProfileScreen } from './BusinessProfileScreen';
import { AddLeadModal } from './AddLeadModal';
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
  Target,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';

type ScreenId = 'campaigns' | 'discover' | 'prospects' | 'research' | 'outreach' | 'pipeline' | 'templates' | 'settings';

const SCREEN_LABELS: Record<ScreenId, string> = {
  campaigns: 'Campaigns',
  discover: 'Find prospects',
  prospects: 'Prospects',
  research: 'Find business details',
  outreach: 'Outreach',
  pipeline: 'Deals pipeline',
  templates: 'Templates',
  settings: 'Settings'
};

export function QuarryShell() {
  const {
    regionInput,
    category,
    searchResult,
    leads,
    bulkSelectedIds,
    runBatchOsint,
    theme,
    toggleTheme
  } = useQuarry();

  const [screen, setScreen] = useState<ScreenId>('discover');
  const [inspectedLeadId, setInspectedLeadId] = useState<string | number | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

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
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  };

  const discoverCount = searchResult?.businesses.length || 0;
  const prospectsCount = leads.length || discoverCount;
  const activeDealsCount = leads.filter(l => l.status && l.status !== 'new').length;
  const queueCount = bulkSelectedIds.size;

  return (
    <div className="q-app h-screen w-screen overflow-hidden flex">
      {/* LEFT SIDEBAR (224px expanded / 60px icon rail collapsed) */}
      <aside
        className={`${sidebarCollapsed ? 'w-[60px] px-2' : 'w-[224px] px-3'} shrink-0 flex flex-col justify-between py-3.5 overflow-hidden transition-[width] duration-200 ease-out`}
        style={{ backgroundColor: 'var(--q-surface)', borderRight: '1px solid var(--q-border)' }}
      >
        <div>
          {/* Workspace Header */}
          <div className={`${sidebarCollapsed ? 'justify-center px-0' : 'px-2'} pb-3 mb-3 flex items-center justify-between`} style={{ borderBottom: '1px solid var(--q-border)' }}>
            <div className="flex items-center gap-2.5 min-w-0" title={sidebarCollapsed ? 'Quarry' : undefined}>
              <div
                className="w-7 h-7 rounded-[7px] flex items-center justify-center text-xs font-bold shrink-0"
                style={{ backgroundColor: 'var(--q-cta-bg)', color: 'var(--q-cta-fg)' }}
              >
                Q
              </div>
              <div className={`${sidebarCollapsed ? 'hidden' : ''} min-w-0`}>
                <div className="text-[13px] font-semibold tracking-tight truncate" style={{ color: 'var(--q-ink)' }}>
                  Quarry
                </div>
                <div className="text-[10px] truncate" style={{ color: 'var(--q-muted)' }}>
                  {regionInput || 'Select city'} · {category || 'Niche'}
                </div>
              </div>
            </div>
          </div>

          {/* Pipeline Section */}
          <div className={`${sidebarCollapsed ? 'hidden' : ''} px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]`} style={{ color: 'var(--q-muted)' }}>
            Pipeline
          </div>
          {[
            { id: 'campaigns', label: 'Campaigns', icon: Target },
            { id: 'discover', label: 'Find prospects', icon: Search, count: discoverCount > 0 ? discoverCount : undefined },
            { id: 'prospects', label: 'Prospects', icon: Users, count: prospectsCount },
            { id: 'research', label: 'Find details', icon: Radar, count: queueCount > 0 ? queueCount : undefined },
            { id: 'outreach', label: 'Outreach', icon: Send, count: queueCount > 0 ? queueCount : undefined },
            { id: 'pipeline', label: 'Deals', icon: Kanban, count: activeDealsCount }
          ].map(item => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setInspectedLeadId(null); setScreen(item.id as ScreenId); }}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-2.5'} py-2 rounded-[8px] text-[13px] mb-0.5 transition-colors`}
                style={{
                  backgroundColor: active ? 'var(--q-card)' : 'transparent',
                  border: `1px solid ${active ? 'var(--q-border)' : 'transparent'}`,
                  color: active ? 'var(--q-ink)' : 'var(--q-body)',
                  fontWeight: active ? 600 : 500
                }}
              >
                <span className="flex items-center gap-2">
                  <Icon className={sidebarCollapsed ? 'w-4 h-4' : 'w-3.5 h-3.5'} style={{ color: active ? 'var(--q-ok)' : 'var(--q-muted)' }} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.count !== undefined && (
                  <span
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}

          {/* Outreach Assets */}
          <div className={`${sidebarCollapsed ? 'hidden' : ''} px-2 mt-4 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]`} style={{ color: 'var(--q-muted)' }}>
            Assets
          </div>
          {sidebarCollapsed && <div className="my-2 mx-2" style={{ borderTop: '1px solid var(--q-border)' }} />}
          {[
            { id: 'templates', label: 'Preview pages', icon: LayoutTemplate, badge: templateCount > 0 ? String(templateCount) : undefined },
            { id: 'settings', label: 'Settings', icon: Settings }
          ].map(item => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setInspectedLeadId(null); setScreen(item.id as ScreenId); }}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-2.5'} py-2 rounded-[8px] text-[13px] mb-0.5 transition-colors`}
                style={{
                  backgroundColor: active ? 'var(--q-card)' : 'transparent',
                  border: `1px solid ${active ? 'var(--q-border)' : 'transparent'}`,
                  color: active ? 'var(--q-ink)' : 'var(--q-body)',
                  fontWeight: active ? 600 : 500
                }}
              >
                <span className="flex items-center gap-2">
                  <Icon className={sidebarCollapsed ? 'w-4 h-4' : 'w-3.5 h-3.5'} style={{ color: active ? 'var(--q-ok)' : 'var(--q-muted)' }} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.badge && (
                  <span
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Clean Footer Status */}
        <div className={`pt-3 ${sidebarCollapsed ? 'justify-center' : 'px-2 justify-between'} flex items-center text-[11px]`} style={{ borderTop: '1px solid var(--q-border)', color: 'var(--q-muted)' }}>
          {sidebarCollapsed ? (
            <span className="font-mono">v2</span>
          ) : (
            <>
              <span>Quarry OS</span>
              <span className="font-mono">v2</span>
            </>
          )}
        </div>
      </aside>

      {/* MAIN CONTENT SHELL */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* CALM 52px BREADCRUMB TOPBAR (WarmyBiz Pattern) */}
        <header
          className="h-[52px] shrink-0 px-6 flex items-center justify-between gap-3 relative z-[1100]"
          style={{ backgroundColor: 'var(--q-card)', borderBottom: '1px solid var(--q-border)' }}
        >
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)'}
              aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
              aria-pressed={sidebarCollapsed}
              className="q-btn h-8 w-8 rounded-[8px] flex items-center justify-center mr-1"
              style={{ color: 'var(--q-muted)' }}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <span style={{ color: 'var(--q-muted)' }}>Quarry</span>
            <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--q-muted)' }} />
            <button
              type="button"
              onClick={() => setInspectedLeadId(null)}
              className={inspectedLead ? 'hover:underline' : 'font-semibold'}
              style={{ color: inspectedLead ? 'var(--q-muted)' : 'var(--q-ink)' }}
            >
              {SCREEN_LABELS[screen]}
            </button>
            {inspectedLead && (
              <>
                <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--q-muted)' }} />
                <span className="font-semibold truncate max-w-[260px]" style={{ color: 'var(--q-ink)' }}>
                  {inspectedLead.business_name}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--q-ok)' }} />
              Live
            </span>

            <button
              type="button"
              onClick={triggerCmdK}
              className="q-btn h-8 px-3 rounded-[8px] text-xs flex items-center gap-2"
              style={{ color: 'var(--q-muted)' }}
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search prospects</span>
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}>
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
              aria-label="Toggle theme"
              className="q-btn h-8 w-8 rounded-[8px] flex items-center justify-center"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {/* ACTIVE SCREEN BODY */}
        <main className="flex-1 overflow-y-auto px-6 py-5">
          {inspectedLead ? (
            <BusinessProfileScreen
              business={inspectedLead}
              backLabel={SCREEN_LABELS[screen]}
              onBack={() => setInspectedLeadId(null)}
              onGoToResearch={() => { setInspectedLeadId(null); setScreen('research'); }}
              onGoToOutreach={() => { setInspectedLeadId(null); setScreen('outreach'); }}
            />
          ) : (
            <>
              {screen === 'campaigns' && (
                <CampaignsScreen
                  onGoToDiscover={() => setScreen('discover')}
                  onOpenCampaignProspects={() => setScreen('prospects')}
                  onBulkResearch={(ids) => {
                    setScreen('research');
                    runBatchOsint(ids, false);
                  }}
                  onBulkOutreach={() => setScreen('outreach')}
                />
              )}
              {screen === 'discover' && (
                <DiscoverScreen
                  onInspect={(b) => setInspectedLeadId(b.id)}
                  onOpenAddLead={() => setIsAddModalOpen(true)}
                  onBulkResearch={(ids) => {
                    setScreen('research');
                    runBatchOsint(ids, false);
                  }}
                  onBulkOutreach={() => setScreen('outreach')}
                />
              )}
              {screen === 'prospects' && (
                <ProspectsScreen
                  onInspect={(b) => setInspectedLeadId(b.id)}
                  onGoToDiscover={() => setScreen('discover')}
                  onBulkResearch={(ids) => {
                    setScreen('research');
                    runBatchOsint(ids, false);
                  }}
                  onBulkOutreach={() => setScreen('outreach')}
                />
              )}
              {screen === 'research' && (
                <FindDetailsScreen onGoToOutreach={() => setScreen('outreach')} />
              )}
              {screen === 'outreach' && <OutreachScreen />}
              {screen === 'pipeline' && <PipelineScreen onInspect={(b) => setInspectedLeadId(b.id)} />}
              {screen === 'templates' && <TemplatesScreen onUseTemplate={() => setScreen('outreach')} />}
              {screen === 'settings' && <SettingsScreen />}
            </>
          )}
        </main>
      </div>

      {/* ADD LEAD MODAL */}
      <AddLeadModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
    </div>
  );
}
