'use client';

import React, { useState } from 'react';
import { ScannerHeader } from './ScannerHeader';
import { ProfileLinkBar } from './ProfileLinkBar';
import { TargetSpaceCard } from './TargetSpaceCard';
import { BusinessListSidebar } from './BusinessListSidebar';
import { BusinessDetailPanel } from './BusinessDetailPanel';
import { BulkLeadTableView } from './BulkLeadTableView';
import MapView from './MapView';
import { useQuarry } from '../context/QuarryContext';
import { Map, Table2, Command } from 'lucide-react';

export function ScannerWorkspace() {
  const { selectBusiness } = useQuarry();
  const [viewMode, setViewMode] = useState<'radar' | 'table'>('radar');

  return (
    <div className="min-h-screen flex flex-col bg-[#050505]">
      {/* 1. Header (Sticky) */}
      <ScannerHeader />

      {/* 2. Direct Profile Link & Phone Bar */}
      <ProfileLinkBar />

      {/* 3. Current Target Space Card (Collapsed by default) */}
      <TargetSpaceCard />

      {/* 4. View Switcher Bar (Radar Map vs Bulk Table + Cmd+K hint) */}
      <div className="max-w-[1600px] w-full mx-auto px-4 pt-3 flex items-center justify-between gap-2">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#0c0c0c] border border-[#171717]">
          <button
            type="button"
            onClick={() => setViewMode('radar')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              viewMode === 'radar'
                ? 'bg-emerald-500 text-black shadow-sm'
                : 'text-[#8a8a8a] hover:text-white'
            }`}
          >
            <Map className="w-3.5 h-3.5" />
            <span>Radar &amp; Pitch</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              viewMode === 'table'
                ? 'bg-emerald-500 text-black shadow-sm'
                : 'text-[#8a8a8a] hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>Bulk Table View</span>
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-[#7e7e7e]">
          <Command className="w-3 h-3" />
          <span>Press <kbd className="px-1.5 py-0.5 rounded bg-[#0c0c0c] border border-[#1c1c1c] text-[#cfcfcf]">Ctrl+K</kbd> to jump anywhere</span>
        </div>
      </div>

      {/* 5. Main Workspace Area */}
      {viewMode === 'table' ? (
        <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-3">
          <BulkLeadTableView
            onInspectLead={(id) => {
              selectBusiness(id);
              setViewMode('radar');
            }}
          />
        </main>
      ) : (
        <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Sidebar (lg:col-span-4 xl:col-span-3) */}
          <section className="lg:col-span-4 xl:col-span-3 h-[calc(100vh-175px)] sticky top-[145px]">
            <BusinessListSidebar />
          </section>

          {/* Right Canvas (lg:col-span-8 xl:col-span-9) */}
          <section className="lg:col-span-8 xl:col-span-9 space-y-4">
            <MapView />
            <BusinessDetailPanel />
          </section>
        </main>
      )}
    </div>
  );
}
