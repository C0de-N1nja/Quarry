'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { DiscoverScreen } from './DiscoverScreen';
import { FindDetailsScreen } from './FindDetailsScreen';
import { OutreachScreen } from './OutreachScreen';
import { PipelineScreen } from './PipelineScreen';
import { TemplatesScreen } from './TemplatesScreen';
import { SettingsScreen } from './SettingsScreen';
import { LeadInspectorDrawer } from './LeadInspectorDrawer';
import { AddLeadModal } from './AddLeadModal';
import {
  Search,
  Radar,
  Send,
  Kanban,
  LayoutTemplate,
  Settings,
  MapPin,
  Tag,
  ChevronDown,
  X,
  Plus,
  Sun,
  Moon,
  FileSpreadsheet,
  Check
} from 'lucide-react';

type ScreenId = 'discover' | 'research' | 'outreach' | 'pipeline' | 'templates' | 'settings';

const PRESET_CITIES = [
  'Dubai, UAE',
  'New York, NY',
  'Austin, TX',
  'Dallas, TX',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Chicago, IL',
  'London, UK',
  'Sydney, AU',
  'Melbourne, AU',
  'Hobart, TAS',
  'Toronto, CA'
];

const PRESET_NICHES = [
  'Dentist',
  'Roofing',
  'Plumbing',
  'HVAC',
  'Flooring & Tiling',
  'Electrician',
  'Landscaping',
  'Chiropractor',
  'Med Spa',
  'Auto Detailing',
  'Law Firm',
  'Real Estate',
  'Solar Installation',
  'Kitchen Remodeling'
];

export function QuarryShell() {
  const {
    regionInput,
    setRegionInput,
    category,
    setCategory,
    scanLimit,
    setScanLimit,
    searchHistory,
    runScan,
    isScanning,
    searchResult,
    leads,
    bulkSelectedIds,
    runBatchOsint,
    theme,
    toggleTheme
  } = useQuarry();

  const [screen, setScreen] = useState<ScreenId>('discover');
  const [inspectedLead, setInspectedLead] = useState<BusinessItem | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const [isCityOpen, setIsCityOpen] = useState(false);
  const [isNicheOpen, setIsNicheOpen] = useState(false);
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const cityRef = useRef<HTMLDivElement>(null);
  const nicheRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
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
    const onClickOutside = (e: MouseEvent) => {
      if (cityRef.current && !cityRef.current.contains(e.target as Node)) setIsCityOpen(false);
      if (nicheRef.current && !nicheRef.current.contains(e.target as Node)) setIsNicheOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const allCities = Array.from(new Set([...searchHistory, ...PRESET_CITIES]));
  const filteredCities = allCities.filter(c =>
    !regionInput.trim() || c.toLowerCase().includes(regionInput.trim().toLowerCase())
  );

  const allNiches = Array.from(new Set([...templateNiches, ...PRESET_NICHES]));
  const filteredNiches = allNiches.filter(n =>
    !category.trim() || n.toLowerCase().includes(category.trim().toLowerCase())
  );

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsCityOpen(false);
    setIsNicheOpen(false);
    runScan(regionInput, category, scanLimit);
  };

  const discoverCount = searchResult?.businesses.length || 0;
  const pipelineCount = leads.length || discoverCount;
  const queueCount = bulkSelectedIds.size || Math.min(discoverCount, 10);

  return (
    <div className="q-app h-screen w-screen overflow-hidden flex">
      {/* LEFT SIDEBAR (232px) */}
      <aside
        className="w-[232px] shrink-0 flex flex-col justify-between px-3 py-3.5"
        style={{ backgroundColor: 'var(--q-surface)', borderRight: '1px solid var(--q-border)' }}
      >
        <div>
          {/* Workspace Header */}
          <div
            className="q-card rounded-[8px] px-2.5 py-2 mb-4 flex items-center justify-between"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-xs font-bold shrink-0"
                style={{ backgroundColor: 'var(--q-cta-bg)', color: 'var(--q-cta-fg)' }}
              >
                Q
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold tracking-tight truncate" style={{ color: 'var(--q-ink)' }}>
                  Quarry
                </div>
                <div className="text-[10px] truncate" style={{ color: 'var(--q-muted)' }}>
                  {regionInput || 'Select City'} · {category || 'Niche'}
                </div>
              </div>
            </div>
            <span className="text-[10px] font-mono" style={{ color: 'var(--q-muted)' }}>v2</span>
          </div>

          {/* Workflow Navigation */}
          <div className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--q-muted)' }}>
            Workflow
          </div>
          {[
            { id: 'discover', label: '1. Discover', icon: Search, count: discoverCount },
            { id: 'research', label: '2. Find Details', icon: Radar, count: queueCount },
            { id: 'outreach', label: '3. Outreach', icon: Send, count: queueCount },
            { id: 'pipeline', label: '4. Pipeline', icon: Kanban, count: pipelineCount }
          ].map(item => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id as ScreenId)}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-[7px] text-[13px] mb-0.5 transition-colors"
                style={{
                  backgroundColor: active ? 'var(--q-card)' : 'transparent',
                  border: `1px solid ${active ? 'var(--q-border)' : 'transparent'}`,
                  color: active ? 'var(--q-ink)' : 'var(--q-body)',
                  fontWeight: active ? 600 : 500
                }}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5" style={{ color: active ? 'var(--q-ink)' : 'var(--q-muted)' }} />
                  <span>{item.label}</span>
                </span>
                <span
                  className="text-[11px] font-mono px-1.5 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}
                >
                  {item.count}
                </span>
              </button>
            );
          })}

          {/* Workspace Assets */}
          <div className="px-2 mt-4 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--q-muted)' }}>
            Workspace
          </div>
          {[
            { id: 'templates', label: 'Templates', icon: LayoutTemplate, badge: templateNiches.length > 0 ? String(templateNiches.length) : undefined },
            { id: 'settings', label: 'Settings', icon: Settings }
          ].map(item => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id as ScreenId)}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-[7px] text-[13px] mb-0.5 transition-colors"
                style={{
                  backgroundColor: active ? 'var(--q-card)' : 'transparent',
                  border: `1px solid ${active ? 'var(--q-border)' : 'transparent'}`,
                  color: active ? 'var(--q-ink)' : 'var(--q-body)',
                  fontWeight: active ? 600 : 500
                }}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5" style={{ color: active ? 'var(--q-ink)' : 'var(--q-muted)' }} />
                  <span>{item.label}</span>
                </span>
                {item.badge && (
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

        {/* Footer Controls */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="q-btn w-full h-8 px-2.5 rounded-[7px] text-xs font-medium flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </span>
            <span className="text-[10px] font-mono" style={{ color: 'var(--q-muted)' }}>Ctrl+K</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT SHELL */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* SINGLE 56px CONTEXTUAL TOPBAR */}
        <header
          className="h-14 shrink-0 px-5 flex items-center justify-between gap-3 relative z-[1100]"
          style={{ backgroundColor: 'var(--q-card)', borderBottom: '1px solid var(--q-border)' }}
        >
          {screen === 'discover' ? (
            <>
              <form onSubmit={handleScanSubmit} className="flex items-center gap-2 flex-1 max-w-[740px]">
                {/* City Combobox */}
                <div className="relative flex-1 min-w-[180px]" ref={cityRef}>
                  <MapPin className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--q-muted)' }} />
                  <input
                    type="text"
                    value={regionInput}
                    onChange={(e) => setRegionInput(e.target.value)}
                    onFocus={() => { setIsCityOpen(true); setIsNicheOpen(false); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') setIsCityOpen(false); }}
                    placeholder="City / Location"
                    className="q-input w-full h-8 pl-8 pr-12 rounded-[7px] text-xs outline-none"
                  />
                  <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center">
                    {regionInput && (
                      <button type="button" onClick={() => setRegionInput('')} className="p-1" style={{ color: 'var(--q-muted)' }}>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setIsCityOpen(p => !p); setIsNicheOpen(false); }}
                      className="p-1"
                      style={{ color: 'var(--q-muted)' }}
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCityOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {isCityOpen && (
                    <div
                      className="absolute left-0 right-0 top-full mt-1.5 rounded-[10px] p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto"
                      style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                    >
                      {filteredCities.map(c => (
                        <div
                          key={c}
                          onClick={() => { setRegionInput(c); setIsCityOpen(false); }}
                          className="px-2.5 py-1.5 rounded-[6px] text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)]"
                          style={{ color: 'var(--q-ink)' }}
                        >
                          <span>{c}</span>
                          {regionInput.trim().toLowerCase() === c.toLowerCase() && <Check className="w-3 h-3" style={{ color: 'var(--q-ok)' }} />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Niche Combobox */}
                <div className="relative flex-1 min-w-[180px]" ref={nicheRef}>
                  <Tag className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--q-muted)' }} />
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    onFocus={() => { setIsNicheOpen(true); setIsCityOpen(false); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') setIsNicheOpen(false); }}
                    placeholder="Niche / Business"
                    className="q-input w-full h-8 pl-8 pr-12 rounded-[7px] text-xs outline-none"
                  />
                  <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center">
                    {category && (
                      <button type="button" onClick={() => setCategory('')} className="p-1" style={{ color: 'var(--q-muted)' }}>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setIsNicheOpen(p => !p); setIsCityOpen(false); }}
                      className="p-1"
                      style={{ color: 'var(--q-muted)' }}
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isNicheOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {isNicheOpen && (
                    <div
                      className="absolute left-0 right-0 top-full mt-1.5 rounded-[10px] p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto"
                      style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                    >
                      {filteredNiches.map(n => {
                        const hasTpl = templateNiches.some(t => t.toLowerCase() === n.toLowerCase());
                        return (
                          <div
                            key={n}
                            onClick={() => { setCategory(n); setIsNicheOpen(false); }}
                            className="px-2.5 py-1.5 rounded-[6px] text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)]"
                            style={{ color: 'var(--q-ink)' }}
                          >
                            <span>{n}</span>
                            {hasTpl && (
                              <span
                                className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                              >
                                Template
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Limit */}
                <select
                  value={scanLimit}
                  onChange={(e) => setScanLimit(Number(e.target.value))}
                  aria-label="Leads limit"
                  className="q-input h-8 px-2.5 rounded-[7px] text-xs font-medium outline-none cursor-pointer"
                >
                  <option value={10}>10 leads</option>
                  <option value={20}>20 leads</option>
                  <option value={50}>50 leads</option>
                  <option value={100}>100 leads</option>
                </select>

                <button
                  type="submit"
                  disabled={isScanning}
                  className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  {isScanning ? 'Scanning...' : 'Scan Maps'}
                </button>
              </form>

              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Lead</span>
              </button>
            </>
          ) : screen === 'research' ? (
            <>
              <div>
                <h1 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>2. Find Business Details</h1>
                <p className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Verify websites, discover emails, phones, and social profiles</p>
              </div>
              <button
                type="button"
                onClick={() => setScreen('outreach')}
                className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold"
              >
                Continue to Outreach
              </button>
            </>
          ) : screen === 'outreach' ? (
            <>
              <div>
                <h1 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>3. Bulk Outreach &amp; Previews</h1>
                <p className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Send personalized messages with unique 14-day preview links per business</p>
              </div>
              <button
                type="button"
                onClick={() => setScreen('pipeline')}
                className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium"
              >
                View Pipeline
              </button>
            </>
          ) : screen === 'pipeline' ? (
            <>
              <div>
                <h1 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>4. Deals Pipeline</h1>
                <p className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Track leads from New to Closed Won</p>
              </div>
              <button
                type="button"
                onClick={() => window.open('/api/export?format=csv', '_blank')}
                className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          ) : screen === 'templates' ? (
            <div>
              <h1 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Niche Website Templates</h1>
              <p className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Local gitignored templates hydrated live from Notion</p>
            </div>
          ) : (
            <div>
              <h1 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Settings &amp; Integrations</h1>
              <p className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Configure Notion, Preview Links, and SMTP Bulk Email</p>
            </div>
          )}
        </header>

        {/* ACTIVE SCREEN BODY */}
        <main className="flex-1 overflow-y-auto p-5">
          {screen === 'discover' && (
            <DiscoverScreen
              onInspect={(b) => setInspectedLead(b)}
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
          {screen === 'pipeline' && <PipelineScreen onInspect={(b) => setInspectedLead(b)} />}
          {screen === 'templates' && <TemplatesScreen onUseTemplate={() => setScreen('outreach')} />}
          {screen === 'settings' && <SettingsScreen />}
        </main>
      </div>

      {/* OVERLAYS */}
      <LeadInspectorDrawer
        business={inspectedLead}
        onClose={() => setInspectedLead(null)}
        onGoToResearch={() => setScreen('research')}
        onGoToOutreach={() => setScreen('outreach')}
      />
      <AddLeadModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
    </div>
  );
}
