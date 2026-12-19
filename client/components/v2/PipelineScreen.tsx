'use client';

import React from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { getStageBadge, getFollowUpInfo } from '@/constants/crmStatus';
import { ArrowRight, Award } from 'lucide-react';

interface PipelineScreenProps {
  onInspect: (b: BusinessItem) => void;
}

const COLUMNS = [
  { id: 'new', label: 'New', match: (s?: string) => !s || s === 'new' },
  { id: 'messaged', label: 'Contacted (In Sequence)', match: (s?: string) => s === 'messaged' || s === 'contacted' || s === 'follow_up' },
  { id: 'replied', label: 'Replied', match: (s?: string) => s === 'replied' || s === 'negotiating' },
  { id: 'won', label: 'Won Clients', match: (s?: string) => s === 'won' || s === 'closed' }
] as const;

export function PipelineScreen({ onInspect }: PipelineScreenProps) {
  const { leads, searchResult, logOutreachEvent, updateLeadStage } = useQuarry();
  const items = leads.length > 0 ? leads : (searchResult?.businesses || []);

  const handleMarkClient = (e: React.MouseEvent, b: BusinessItem) => {
    e.stopPropagation();
    const raw = window.prompt(`Deal value in USD for ${b.business_name} (optional):`, b.deal_value ? String(b.deal_value) : '');
    if (raw === null) return;
    const parsed = Number(raw.replace(/[^0-9.]/g, ''));
    updateLeadStage(b.id, 'won', Number.isFinite(parsed) && parsed > 0 ? parsed : undefined);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {COLUMNS.map(col => {
        const colItems = items.filter(b => col.match(b.status));
        const wonTotal = col.id === 'won'
          ? colItems.reduce((sum, b) => sum + (Number(b.deal_value) || 0), 0)
          : 0;
        return (
          <div
            key={col.id}
            className="rounded-[10px] p-3 flex flex-col min-h-[480px]"
            style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5" style={{ borderBottom: '1px solid var(--q-border)' }}>
              <div className="flex items-center gap-1.5 min-w-0">
                {col.id === 'won' && <Award className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--q-ok)' }} />}
                <span className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>{col.label}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {col.id === 'won' && wonTotal > 0 && (
                  <span
                    className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    ${wonTotal.toLocaleString()}
                  </span>
                )}
                <span
                  className="text-[11px] font-mono px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}
                >
                  {colItems.length}
                </span>
              </div>
            </div>

            <div className="space-y-2 flex-1 overflow-y-auto max-h-[560px]">
              {colItems.length > 0 ? colItems.map(b => {
                const badge = getStageBadge(b);
                const followUp = getFollowUpInfo(b);
                return (
                  <div
                    key={b.id}
                    onClick={() => onInspect(b)}
                    className="q-card rounded-[8px] p-3 cursor-pointer transition-colors hover:border-[var(--q-border-strong)]"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                        {b.business_name}
                      </div>
                      {col.id !== 'new' && (
                        <span
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                          style={badge.style}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--q-muted)' }}>
                      {b.category} · {b.city || 'Local'} · {b.rating}★
                    </div>
                    {followUp && (
                      <div
                        className="text-[10px] font-medium mt-1"
                        style={{ color: followUp.isDue ? 'var(--q-warn)' : 'var(--q-muted)' }}
                      >
                        {followUp.text}
                        {b.last_contact_channel ? ` · ${b.last_contact_channel}` : ''}
                      </div>
                    )}
                    <div className="flex items-center justify-between mt-2.5 pt-2" style={{ borderTop: '1px solid var(--q-border)' }}>
                      <div className="flex items-center gap-1.5">
                        {(Number(b.preview_opens) || 0) > 0 ? (
                          <span
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: (Number(b.preview_opens) || 0) >= 2 ? 'var(--q-danger-soft)' : 'var(--q-warn-soft)',
                              color: (Number(b.preview_opens) || 0) >= 2 ? 'var(--q-danger)' : 'var(--q-warn)'
                            }}
                          >
                            {(Number(b.preview_opens) || 0) >= 2 ? `Opened ${b.preview_opens}x - Hot` : 'Opened 1x'}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono" style={{ color: b.preview_url ? 'var(--q-ok)' : 'var(--q-muted)' }}>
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
                          className="text-[10px] font-semibold flex items-center gap-0.5 hover:underline"
                          style={{ color: 'var(--q-accent)' }}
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
                          className="text-[10px] font-semibold flex items-center gap-0.5 hover:underline"
                          style={{ color: 'var(--q-info)' }}
                        >
                          <span>Replied</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                      {col.id === 'replied' && (
                        <button
                          type="button"
                          onClick={(e) => handleMarkClient(e, b)}
                          className="text-[10px] font-semibold flex items-center gap-0.5 hover:underline"
                          style={{ color: 'var(--q-ok)' }}
                        >
                          <span>Mark Client</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }) : (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                  No leads in {col.label}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
