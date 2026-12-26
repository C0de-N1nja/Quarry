'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  X,
  Phone,
  Mail,
  Globe,
  ExternalLink,
  Copy,
  Check,
  CloudUpload,
  Radar,
  Send
} from 'lucide-react';

interface LeadInspectorDrawerProps {
  business: BusinessItem | null;
  onClose: () => void;
  onGoToResearch: (b: BusinessItem) => void;
  onGoToOutreach: (b: BusinessItem) => void;
}

export function LeadInspectorDrawer({
  business,
  onClose,
  onGoToResearch,
  onGoToOutreach
}: LeadInspectorDrawerProps) {
  const { pushToNotion, osintLead, isOsinting } = useQuarry();
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!business) return null;

  const hasNoWeb = business.has_no_website === true || business.has_no_website === 1 || !business.website;

  const handleSyncNotion = async () => {
    setIsSyncing(true);
    const res = await pushToNotion(business);
    setIsSyncing(false);
    if (res.synced) {
      toast.success(`Preview link ready for ${business.business_name}`);
    } else if (res.previewUrl) {
      toast.info(`Preview link generated (local mode): ${res.previewUrl}`);
    } else {
      toast.error(res.error || 'Could not sync to Notion');
    }
  };

  const handleCopyPreview = () => {
    if (!business.preview_url) return;
    navigator.clipboard.writeText(business.preview_url);
    setCopiedUrl(true);
    toast.success('Preview link copied');
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[1200] bg-black/30 backdrop-blur-[1px]"
      />
      <aside className="fixed top-0 right-0 bottom-0 z-[1250] w-[440px] max-w-[94vw] flex flex-col shadow-2xl bg-[var(--q-card)] border-l border-[var(--q-border)]">
        {/* Header */}
        <div className="px-5 py-4 flex items-start justify-between gap-3 border-b border-[var(--q-border)]">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold truncate text-[var(--q-ink)]">
              {business.business_name}
            </h2>
            <p className="text-xs mt-0.5 truncate text-[var(--q-muted)]">
              {business.category} · {business.city || 'Local'} · {business.rating}★ ({business.reviews_count} reviews)
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close inspector" className="h-7 w-7 shrink-0 text-[var(--q-muted)] hover:text-[var(--q-ink)]">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {business.address && (
            <div className="text-xs text-[var(--q-body)]">
              {business.address}
            </div>
          )}

          {/* Contact Grid (hairline single surface) */}
          <div className="grid grid-cols-2 rounded-xl border border-[var(--q-border)] overflow-hidden divide-x divide-y divide-[var(--q-border)] bg-[var(--q-card)]">
            <div className="p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 text-[var(--q-muted)]">
                <Phone className="w-3 h-3" /> Phone
              </div>
              <div className="text-xs font-mono font-medium mt-1 break-all text-[var(--q-ink)]">
                {business.phone || 'Not listed'}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 text-[var(--q-muted)]">
                <Mail className="w-3 h-3" /> Email
              </div>
              <div className={cn('text-xs font-mono font-medium mt-1 break-all', business.email ? 'text-[var(--q-ink)]' : 'text-[var(--q-muted)]')}>
                {business.email || 'Not found yet'}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 text-[var(--q-muted)]">
                <Globe className="w-3 h-3" /> Website
              </div>
              <div className={cn('text-xs font-medium mt-1 truncate', hasNoWeb ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-ink)]')}>
                {hasNoWeb ? 'No Official Website' : business.website?.replace(/^https?:\/\/(www\.)?/, '')}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                Opportunity Score
              </div>
              <div className="text-xs font-mono font-semibold tabular-nums mt-1 text-[var(--q-ink)]">
                {business.opportunity_score || 50} / 100
              </div>
            </div>
          </div>

          {/* Preview Link Card */}
          <div className="p-3.5 rounded-xl space-y-2 bg-[var(--q-surface)]/60 border border-[var(--q-border)]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                Personalized Preview Link
              </span>
              <Button variant="outline" size="xs" className="h-6" disabled={isSyncing} onClick={handleSyncNotion}>
                <CloudUpload className="w-3 h-3" />
                <span>{isSyncing ? 'Syncing...' : (business.preview_url ? 'Re-sync' : 'Generate Link')}</span>
              </Button>
            </div>

            {business.preview_url ? (
              <div className="flex items-center justify-between gap-2">
                <a
                  href={business.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono truncate hover:underline text-[var(--q-ink)]"
                >
                  {business.preview_url}
                </a>
                <Button variant="outline" size="icon" className="h-6 w-6 shrink-0" onClick={handleCopyPreview} title="Copy link">
                  {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-[var(--q-muted)]">
                Click Generate Link to sync this business to Notion and create a unique 14-day template preview.
              </p>
            )}
          </div>

          {/* Key Gaps */}
          {Array.isArray(business.gaps) && business.gaps.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                Detected Gaps
              </div>
              {business.gaps.slice(0, 3).map((g, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]">
                  <div className="text-xs font-semibold text-[var(--q-ink)]">{g.title}</div>
                  <div className="text-[11px] mt-0.5 text-[var(--q-muted)]">{g.description}</div>
                </div>
              ))}
            </div>
          )}

          {/* External Links */}
          <div className="flex items-center gap-2 pt-1">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.business_name + ' ' + (business.city || ''))}`}
              target="_blank"
              rel="noreferrer"
              className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Google Maps</span>
            </a>
            {business.notion_page_url && (
              <a
                href={business.notion_page_url}
                target="_blank"
                rel="noreferrer"
                className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Notion Page</span>
              </a>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 flex items-center gap-2 border-t border-[var(--q-border)] bg-[var(--q-surface)]">
          <Button
            variant="secondary"
            disabled={isOsinting}
            onClick={() => {
              onClose();
              osintLead(business, true);
              onGoToResearch(business);
            }}
            className="flex-1 font-semibold"
          >
            <Radar className={cn('w-3.5 h-3.5', isOsinting && 'animate-spin')} />
            <span>Find Details</span>
          </Button>
          <Button
            onClick={() => {
              onClose();
              onGoToOutreach(business);
            }}
            className="flex-1 font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Open Outreach</span>
          </Button>
        </div>
      </aside>
    </>
  );
}
