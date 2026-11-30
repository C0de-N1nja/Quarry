'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useQuarry } from '../context/QuarryContext';
import { Search, MapPin, Tag, Compass, FileSpreadsheet, PenTool, Settings, Users, LogOut, X, Clock, Trash2, Sun, Moon, ChevronDown, Check } from 'lucide-react';

const PRESET_CITIES = [
  'New York, NY',
  'Austin, TX',
  'Dallas, TX',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Chicago, IL',
  'Atlanta, GA',
  'Phoenix, AZ',
  'London, UK',
  'Sydney, AU',
  'Melbourne, AU',
  'Hobart, TAS',
  'Toronto, CA',
  'Dubai, UAE'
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
  'Kitchen Remodeling',
  'Pool Service',
  'Pest Control',
  'Veterinary Clinic',
  'Cleaning Service'
];

export function ScannerHeader() {
  const {
    regionInput,
    setRegionInput,
    category,
    setCategory,
    scanLimit,
    setScanLimit,
    searchHistory,
    deleteSearchHistoryItem,
    clearSearchHistory,
    runScan,
    isScanning,
    activeWorkspace,
    setActiveWorkspace,
    leads,
    setIsEmailSignatureModalOpen,
    setIsSettingsModalOpen,
    theme,
    toggleTheme
  } = useQuarry();

  const [isCityOpen, setIsCityOpen] = useState(false);
  const [isNicheOpen, setIsNicheOpen] = useState(false);
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const cityDropdownRef = useRef<HTMLDivElement>(null);
  const nicheDropdownRef = useRef<HTMLDivElement>(null);

  // Fetch installed template niches once so they appear highlighted in the Niche dropdown
  useEffect(() => {
    fetch('/api/templates')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.templates && Array.isArray(data.templates)) {
          const names = data.templates
            .map((t: any) => t.niche || t.name)
            .filter(Boolean)
            .map((n: string) => n.charAt(0).toUpperCase() + n.slice(1));
          setTemplateNiches(Array.from(new Set(names)));
        }
      })
      .catch(() => {});
  }, []);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (cityDropdownRef.current && !cityDropdownRef.current.contains(e.target as Node)) {
        setIsCityOpen(false);
      }
      if (nicheDropdownRef.current && !nicheDropdownRef.current.contains(e.target as Node)) {
        setIsNicheOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cityQuery = regionInput.trim().toLowerCase();
  const filteredHistory = searchHistory.filter(h =>
    !cityQuery || h.toLowerCase().includes(cityQuery)
  );
  const filteredPresetCities = PRESET_CITIES.filter(c =>
    (!cityQuery || c.toLowerCase().includes(cityQuery)) &&
    !searchHistory.some(h => h.toLowerCase() === c.toLowerCase())
  );

  const nicheQuery = category.trim().toLowerCase();
  const allNiches = Array.from(new Set([...templateNiches, ...PRESET_NICHES]));
  const filteredNiches = allNiches.filter(n =>
    !nicheQuery || n.toLowerCase().includes(nicheQuery)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsCityOpen(false);
    setIsNicheOpen(false);
    runScan(regionInput, category, scanLimit);
  };

  const handleExportCsv = () => {
    window.open('/api/export?format=csv', '_blank');
  };

  return (
    <header className="sticky top-0 z-[1100] w-full bg-[#050505]/90 backdrop-blur-xl border-b border-[#111111]">
      <div className="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Brand / Logo */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center border border-emerald-400/30 shadow-lg shadow-emerald-950/40">
            <span className="text-white font-black text-sm tracking-tighter">Q</span>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-white tracking-tight">Quarry</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                INTELLIGENCE SUITE
              </span>
            </div>
            <p className="text-[11px] text-[#7e7e7e]">Lead Intelligence & Pitch Studio</p>
          </div>
        </div>

        {/* Scan Parameters Form */}
        <form onSubmit={handleSubmit} className="flex flex-1 max-w-[850px] items-center gap-2">
          {/* City / Location Combobox (Manual Input + Clickable Dropdown) */}
          <div className="relative flex-[1.1] min-w-[210px]" ref={cityDropdownRef}>
            <div className="relative flex items-center">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8a8a] pointer-events-none" />
              <input
                type="text"
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value)}
                onFocus={() => {
                  setIsCityOpen(true);
                  setIsNicheOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setIsCityOpen(false);
                }}
                placeholder="City / Location (e.g. New York, NY)"
                className="w-full bg-[#0c0c0c] border border-[#1c1c1c] hover:border-[#242424] focus:border-emerald-500/50 rounded-[14px] pl-9 pr-14 py-2 text-sm text-white placeholder-[#7e7e7e] outline-none transition-colors"
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                {regionInput && (
                  <button
                    type="button"
                    onClick={() => setRegionInput('')}
                    aria-label="Clear city"
                    className="text-[#7e7e7e] hover:text-white p-1 rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsCityOpen(prev => !prev);
                    setIsNicheOpen(false);
                  }}
                  aria-label="Toggle city dropdown"
                  className="text-[#8a8a8a] hover:text-emerald-400 p-1 rounded-lg transition-colors"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${isCityOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {/* City Dropdown Menu */}
            {isCityOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#0c0c0c] border border-[#1c1c1c] rounded-2xl p-2 shadow-2xl z-[1200] backdrop-blur-xl">
                {filteredHistory.length > 0 && (
                  <div className="mb-2">
                    <div className="flex items-center justify-between px-2.5 py-1 text-[10px] uppercase tracking-[1.4px] text-[#7e7e7e] font-semibold border-b border-[#141414] pb-1 mb-1">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-[#8a8a8a]" /> Recent Searches
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSearchHistory();
                        }}
                        className="text-[#7e7e7e] hover:text-rose-400 transition-colors flex items-center gap-1 text-[10px]"
                      >
                        <Trash2 className="w-2.5 h-2.5" /> Clear
                      </button>
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-0.5">
                      {filteredHistory.map((item) => (
                        <div
                          key={item}
                          onClick={() => {
                            setRegionInput(item);
                            setIsCityOpen(false);
                          }}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded-xl hover:bg-[#171717] cursor-pointer text-xs text-[#cfcfcf] group transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                            {item}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteSearchHistoryItem(item);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 text-[#7e7e7e] hover:text-rose-400"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="px-2.5 py-1 text-[10px] uppercase tracking-[1.4px] text-[#7e7e7e] font-semibold border-b border-[#141414] pb-1 mb-1">
                    Popular Target Cities
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-0.5">
                    {filteredPresetCities.length > 0 ? (
                      filteredPresetCities.map((city) => {
                        const isSelected = regionInput.trim().toLowerCase() === city.toLowerCase();
                        return (
                          <div
                            key={city}
                            onClick={() => {
                              setRegionInput(city);
                              setIsCityOpen(false);
                            }}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl hover:bg-[#171717] cursor-pointer text-xs transition-colors ${
                              isSelected ? 'bg-emerald-500/10 text-emerald-300 font-semibold' : 'text-[#cfcfcf]'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <MapPin className="w-3.5 h-3.5 text-[#8a8a8a]" />
                              {city}
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                          </div>
                        );
                      })
                    ) : (
                      <div className="px-3 py-2 text-xs text-[#7e7e7e]">
                        Press Enter or click Scan to search &quot;{regionInput}&quot;
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Niche / Domain Combobox (Manual Input + Clickable Dropdown) */}
          <div className="relative flex-1 min-w-[210px]" ref={nicheDropdownRef}>
            <div className="relative flex items-center">
              <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8a8a] pointer-events-none" />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                onFocus={() => {
                  setIsNicheOpen(true);
                  setIsCityOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setIsNicheOpen(false);
                }}
                placeholder="Niche / Domain (e.g. Dentist)"
                className="w-full bg-[#0c0c0c] border border-[#1c1c1c] hover:border-[#242424] focus:border-emerald-500/50 rounded-[14px] pl-9 pr-14 py-2 text-sm text-white placeholder-[#7e7e7e] outline-none transition-colors"
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                {category && (
                  <button
                    type="button"
                    onClick={() => setCategory('')}
                    aria-label="Clear niche"
                    className="text-[#7e7e7e] hover:text-white p-1 rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsNicheOpen(prev => !prev);
                    setIsCityOpen(false);
                  }}
                  aria-label="Toggle niche dropdown"
                  className="text-[#8a8a8a] hover:text-emerald-400 p-1 rounded-lg transition-colors"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${isNicheOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {/* Niche Dropdown Menu */}
            {isNicheOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#0c0c0c] border border-[#1c1c1c] rounded-2xl p-2 shadow-2xl z-[1200] backdrop-blur-xl">
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-[1.4px] text-[#7e7e7e] font-semibold border-b border-[#141414] pb-1 mb-1">
                  Select Niche or Type Custom
                </div>
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {filteredNiches.length > 0 ? (
                    filteredNiches.map((niche) => {
                      const hasTemplate = templateNiches.some(t => t.toLowerCase() === niche.toLowerCase());
                      const isSelected = category.trim().toLowerCase() === niche.toLowerCase();
                      return (
                        <div
                          key={niche}
                          onClick={() => {
                            setCategory(niche);
                            setIsNicheOpen(false);
                          }}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl hover:bg-[#171717] cursor-pointer text-xs transition-colors ${
                            isSelected ? 'bg-emerald-500/10 text-emerald-300 font-semibold' : 'text-[#cfcfcf]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Tag className="w-3.5 h-3.5 text-[#8a8a8a]" />
                            {niche}
                          </span>
                          <span className="flex items-center gap-1.5">
                            {hasTemplate && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[9px] font-semibold">
                                Template Ready
                              </span>
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="px-3 py-2 text-xs text-[#7e7e7e]">
                      Press Enter or click Scan to search &quot;{category}&quot;
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Leads Limit Selector */}
          <div className="relative w-28">
            <Compass className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8a8a]" />
            <select
              value={scanLimit}
              onChange={(e) => setScanLimit(Number(e.target.value))}
              aria-label="Maximum leads to scrape"
              className="w-full bg-[#0c0c0c] border border-[#1c1c1c] hover:border-[#242424] focus:border-emerald-500/50 rounded-[14px] pl-9 pr-2 py-2 text-sm text-white outline-none cursor-pointer appearance-none transition-colors"
            >
              <option value={10}>10 leads</option>
              <option value={20}>20 leads</option>
              <option value={50}>50 leads</option>
              <option value={100}>100 leads</option>
            </select>
          </div>

          {/* Scan Action Button */}
          <button
            type="submit"
            disabled={isScanning}
            className="flex items-center gap-1.5 px-4 py-2 rounded-[14px] bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition-all shadow-md shadow-emerald-950/30 disabled:opacity-50 shrink-0"
          >
            <Search className="w-4 h-4" />
            {isScanning ? 'Scanning...' : 'Scan'}
          </button>
        </form>

        {/* Global Navigation and Utility Bar */}
        <div className="flex items-center gap-1.5">
          {/* CSV Export */}
          <button
            type="button"
            onClick={handleExportCsv}
            title="Export CSV"
            className="p-2 rounded-[14px] bg-[#0c0c0c] border border-[#1c1c1c] hover:border-amber-500/40 text-[#8a8a8a] hover:text-amber-300 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
          </button>

          {/* Email Signature Config */}
          <button
            type="button"
            onClick={() => setIsEmailSignatureModalOpen(true)}
            title="Email Signature"
            className="p-2 rounded-[14px] bg-[#0c0c0c] border border-[#1c1c1c] hover:border-sky-500/40 text-[#8a8a8a] hover:text-sky-300 transition-colors"
          >
            <PenTool className="w-4 h-4" />
          </button>

          {/* Settings */}
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            title="Settings & API Engine"
            className="p-2 rounded-[14px] bg-[#0c0c0c] border border-[#1c1c1c] hover:border-violet-500/40 text-[#8a8a8a] hover:text-violet-300 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Theme Toggle (Dark / Light) */}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            className="p-2 rounded-[14px] bg-[#0c0c0c] border border-[#1c1c1c] hover:border-amber-400/50 text-[#8a8a8a] hover:text-amber-300 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-sky-400" />}
          </button>

          {/* Workspace Switcher: Scanner vs Leads */}
          <button
            type="button"
            onClick={() => setActiveWorkspace(activeWorkspace === 'scanner' ? 'leads' : 'scanner')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-[14px] border text-xs font-semibold transition-all ${
              activeWorkspace === 'leads'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-[#0c0c0c] border-[#1c1c1c] text-[#cfcfcf] hover:border-[#242424]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{activeWorkspace === 'leads' ? 'Back to Scanner' : 'Leads CRM'}</span>
            <span className="px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded-full text-[10px]">
              {leads.length}
            </span>
          </button>

          {/* Reset / Clear Inputs */}
          <button
            type="button"
            onClick={() => {
              setRegionInput('');
              setCategory('');
            }}
            title="Clear City & Niche Inputs"
            className="p-2 rounded-[14px] bg-[#0c0c0c] border border-[#1c1c1c] hover:border-rose-500/40 text-[#8a8a8a] hover:text-rose-300 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
