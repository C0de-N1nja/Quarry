'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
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
      <aside
        className="fixed top-0 right-0 bottom-0 z-[1250] w-[440px] max-w-[94vw] flex flex-col shadow-2xl"
        style={{ backgroundColor: 'var(--q-card)', borderLeft: '1px solid var(--q-border)' }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 flex items-start justify-between gap-3"
          style={{ borderBottom: '1px solid var(--q-border)' }}
        >
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
              {business.business_name}
            </h2>
            <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--q-muted)' }}>
              {business.category} · {business.city || 'Local'} · {business.rating}★ ({business.reviews_count} reviews)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="q-btn h-7 px-2.5 rounded-[7px] text-xs font-medium flex items-center gap-1 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {business.address && (
            <div className="text-xs" style={{ color: 'var(--q-body)' }}>
              {business.address}
            </div>
          )}

          {/* 2x2 Contact Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                <Phone className="w-3 h-3" /> Phone
              </div>
              <div className="text-xs font-mono font-semibold mt-1 break-all" style={{ color: 'var(--q-ink)' }}>
                {business.phone || 'Not listed'}
              </div>
            </div>

            <div className="p-3 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                <Mail className="w-3 h-3" /> Email
              </div>
              <div className="text-xs font-mono font-semibold mt-1 break-all" style={{ color: business.email ? 'var(--q-ink)' : 'var(--q-danger)' }}>
                {business.email || 'Not found yet'}
              </div>
            </div>

            <div className="p-3 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                <Globe className="w-3 h-3" /> Website
              </div>
              <div className="text-xs font-semibold mt-1 truncate" style={{ color: hasNoWeb ? 'var(--q-danger)' : 'var(--q-ok)' }}>
                {hasNoWeb ? 'No Official Website' : business.website?.replace(/^https?:\/\/(www\.)?/, '')}
              </div>
            </div>

            <div className="p-3 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                Opportunity Score
              </div>
              <div className="text-xs font-mono font-semibold mt-1" style={{ color: 'var(--q-ink)' }}>
                {business.opportunity_score || 50} / 100
              </div>
            </div>
          </div>

          {/* Preview Link Card */}
          <div className="p-3.5 rounded-[10px] space-y-2" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                Personalized Preview Link
              </span>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncNotion}
                className="q-btn h-6 px-2 rounded-[6px] text-[11px] font-medium flex items-center gap-1 disabled:opacity-50"
              >
                <CloudUpload className="w-3 h-3" />
                <span>{isSyncing ? 'Syncing...' : (business.preview_url ? 'Re-sync' : 'Generate Link')}</span>
              </button>
            </div>

            {business.preview_url ? (
              <div className="flex items-center justify-between gap-2">
                <a
                  href={business.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono truncate hover:underline"
                  style={{ color: 'var(--q-accent)' }}
                >
                  {business.preview_url}
                </a>
                <button
                  type="button"
                  onClick={handleCopyPreview}
                  className="q-btn h-6 px-2 rounded-[6px] text-[11px] shrink-0 flex items-center gap-1"
                >
                  {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ) : (
              <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                Click Generate Link to sync this business to Notion and create a unique 14-day template preview.
              </p>
            )}
          </div>

          {/* Key Gaps */}
          {Array.isArray(business.gaps) && business.gaps.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                Detected Gaps
              </div>
              {business.gaps.slice(0, 3).map((g, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[9px]"
                  style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
                >
                  <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>{g.title}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--q-muted)' }}>{g.description}</div>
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
              className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Google Maps</span>
            </a>
            {business.notion_page_url && (
              <a
                href={business.notion_page_url}
                target="_blank"
                rel="noreferrer"
                className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Notion Page</span>
              </a>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div
          className="px-5 py-3 flex items-center gap-2"
          style={{ borderTop: '1px solid var(--q-border)', backgroundColor: 'var(--q-surface)' }}
        >
          <button
            type="button"
            disabled={isOsinting}
            onClick={() => {
              onClose();
              osintLead(business, true);
              onGoToResearch(business);
            }}
            className="q-btn flex-1 h-9 rounded-[7px] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Radar className={`w-3.5 h-3.5 ${isOsinting ? 'animate-spin' : ''}`} />
            <span>Find Details</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onGoToOutreach(business);
            }}
            className="q-cta flex-1 h-9 rounded-[7px] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Open Outreach</span>
          </button>
        </div>
      </aside>
    </>
  );
}
