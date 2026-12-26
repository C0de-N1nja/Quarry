'use client';

import React, { useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { getStageBadge, getFollowUpInfo, normalizeLeadStatus } from '@/constants/crmStatus';
import { ArrowRight, Award, Eye, EyeOff } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface PipelineScreenProps {
  onInspect: (b: BusinessItem) => void;
}

const COLUMNS = [
  { id: 'new', label: 'New', match: (s?: string) => normalizeLeadStatus(s) === 'new' },
  { id: 'messaged', label: 'Contacted (In Sequence)', match: (s?: string) => normalizeLeadStatus(s) === 'messaged' },
  { id: 'replied', label: 'Replied', match: (s?: string) => normalizeLeadStatus(s) === 'replied' },
  { id: 'won', label: 'Won Clients', match: (s?: string) => normalizeLeadStatus(s) === 'won' }
] as const;

export function PipelineScreen({ onInspect }: PipelineScreenProps) {
  const { leads, searchResult, logOutreachEvent, updateLeadStage } = useQuarry();
  const [showNewColumn, setShowNewColumn] = useState(false);
  const items = leads.length > 0 ? leads : (searchResult?.businesses || []);
  const newCount = items.filter(b => normalizeLeadStatus(b.status) === 'new').length;
  const visibleColumns = showNewColumn ? COLUMNS : COLUMNS.filter(c => c.id !== 'new');

  const handleMarkClient = (e: React.MouseEvent, b: BusinessItem) => {
    e.stopPropagation();
    const raw = window.prompt(`Deal value in USD for ${b.business_name} (optional):`, b.deal_value ? String(b.deal_value) : '');
    if (raw === null) return;
    const parsed = Number(raw.replace(/[^0-9.]/g, ''));
    updateLeadStage(b.id, 'won', Number.isFinite(parsed) && parsed > 0 ? parsed : undefined);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Deals Board
          </h1>
          <p className="text-xs mt-0.5 text-[var(--q-muted)]">
            {showNewColumn
              ? 'Showing all stages including untouched New leads.'
              : 'Focused on active deals: Contacted, Replied, and Won Clients.'}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          data-tour="deals-toggle"
          onClick={() => setShowNewColumn(prev => !prev)}
        >
          {showNewColumn ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{showNewColumn ? `Hide New (${newCount})` : `Show New (${newCount})`}</span>
        </Button>
      </div>

      <div className={cn('grid grid-cols-1 md:grid-cols-3 gap-3.5', showNewColumn && 'xl:grid-cols-4')}>
      {visibleColumns.map(col => {
        const colItems = items.filter(b => col.match(b.status));
        const wonTotal = col.id === 'won'
          ? colItems.reduce((sum, b) => sum + (Number(b.deal_value) || 0), 0)
          : 0;
        const colDot = col.id === 'won' ? 'bg-[var(--q-ok)]' : col.id === 'replied' ? 'bg-blue-500' : col.id === 'messaged' ? 'bg-[var(--q-ink)]' : 'bg-[var(--q-border-strong)]';
        return (
          <Card key={col.id} className="overflow-hidden flex flex-col min-h-[480px] bg-[var(--q-surface)]/55">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[var(--q-card)] border-b border-[var(--q-border)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className={cn('w-2 h-2 rounded-full shrink-0', colDot)} />
                <span className="text-xs font-semibold truncate text-[var(--q-ink)]">{col.label}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {col.id === 'won' && wonTotal > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-mono font-semibold text-[var(--q-ink)] tabular-nums">
                    ${wonTotal.toLocaleString()}
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded-md text-[10.5px] font-mono tabular-nums bg-[var(--q-surface)] text-[var(--q-muted)]">
                  {colItems.length}
                </span>
              </div>
            </div>

            <div className="p-2.5 space-y-2 flex-1 overflow-y-auto max-h-[580px]">
              {colItems.length > 0 ? colItems.map(b => {
                const badge = getStageBadge(b);
                const followUp = getFollowUpInfo(b);
                return (
                  <Card
                    key={b.id}
                    onClick={() => onInspect(b)}
                    className="rounded-lg p-3 cursor-pointer transition-colors hover:border-[var(--q-border-strong)] bg-[var(--q-card)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                        {b.business_name}
                      </div>
                      {col.id !== 'new' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] shrink-0">
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] truncate mt-0.5 text-[var(--q-muted)]">
                      {b.category} · {b.city || 'Local'} · {b.rating}★
                    </div>
                    {followUp && (
                      <div className={cn('text-[10.5px] font-medium mt-1.5', followUp.isDue ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-muted)]')}>
                        {followUp.text}
                        {b.last_contact_channel ? ` · ${b.last_contact_channel}` : ''}
                      </div>
                    )}
                    <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-[var(--q-border)]">
                      <div className="flex items-center gap-1.5">
                        {(Number(b.preview_opens) || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium tabular-nums text-[var(--q-ink)]">
                            <span className={cn('w-1.5 h-1.5 rounded-full', (Number(b.preview_opens) || 0) >= 2 ? 'bg-rose-500' : 'bg-amber-500')} />
                            {(Number(b.preview_opens) || 0) >= 2 ? `Opened ${b.preview_opens}x` : 'Opened 1x'}
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-mono text-[var(--q-muted)]">
                            {b.preview_url ? 'Preview live' : 'No preview'}
                          </span>
                        )}
                      </div>
                      {col.id === 'new' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            logOutreachEvent(b.id, { channel: 'whatsapp', notes: 'Moved to Contacted', touchStep: 1, followUpDays: 3 });
                          }}
                          className="text-[10.5px] font-medium flex items-center gap-0.5 hover:underline text-[var(--q-ink)] cursor-pointer"
                        >
                          <span>Contacted</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                      {col.id === 'messaged' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateLeadStage(b.id, 'replied');
                          }}
                          className="text-[10.5px] font-medium flex items-center gap-0.5 hover:underline text-[var(--q-ink)] cursor-pointer"
                        >
                          <span>Replied</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                      {col.id === 'replied' && (
                        <button
                          type="button"
                          onClick={(e) => handleMarkClient(e, b)}
                          className="text-[10.5px] font-medium flex items-center gap-0.5 hover:underline text-[var(--q-ok)] cursor-pointer"
                        >
                          <span>Mark Client</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </Card>
                );
              }) : (
                <div className="py-10 text-center text-xs text-[var(--q-muted)]">
                  No leads in {col.label}
                </div>
              )}
            </div>
          </Card>
        );
      })}
      </div>
    </div>
  );
}
