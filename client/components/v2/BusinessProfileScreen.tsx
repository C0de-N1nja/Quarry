'use client';

import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { SocialIconsRow } from './SocialIconsRow';
import {
  ArrowLeft,
  Phone,
  Mail,
  Globe,
  ExternalLink,
  Copy,
  Check,
  CloudUpload,
  Radar,
  Send,
  MapPin,
  Clock,
  Star
} from 'lucide-react';

interface BusinessProfileScreenProps {
  business: BusinessItem;
  backLabel: string;
  onBack: () => void;
  onGoToResearch: (b: BusinessItem) => void;
  onGoToOutreach: (b: BusinessItem) => void;
}

function initials(name: string) {
  const parts = (name || 'B').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'B';
}

export function BusinessProfileScreen({
  business,
  backLabel,
  onBack,
  onGoToResearch,
  onGoToOutreach
}: BusinessProfileScreenProps) {
  const { pushToNotion, osintLead, isOsinting, selectAllBulk, logOutreachEvent, toggleInterested, updateLeadNotes } = useQuarry();
  const [notesDraft, setNotesDraft] = useState(business.notes || '');
  const [savingNotes, setSavingNotes] = useState(false);

  useEffect(() => {
    setNotesDraft(business.notes || '');
  }, [business.id, business.notes]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);

  const hasNoWeb = business.has_no_website === true || business.has_no_website === 1 || !business.website;
  const existingSiteUrl = !hasNoWeb && business.website
    ? (business.website.startsWith('http') ? business.website : `https://${business.website}`)
    : null;

  const defaultPitch = `Hi ${business.business_name} team,\n\nI noticed your listing on Google Maps has ${business.rating}★ across ${business.reviews_count} reviews${hasNoWeb ? ', with no official website linked yet' : ''}.\n\nI built a working website preview for your business using your real details:\n${business.preview_url || '[Click Generate link above to insert unique preview URL]'}\n\nWould you like me to connect it to your domain this week?`;

  const [pitchDraft, setPitchDraft] = useState(defaultPitch);

  useEffect(() => {
    setPitchDraft(defaultPitch);
  }, [business.id, business.preview_url]);

  const handleSyncNotion = async () => {
    setIsSyncing(true);
    const res = await pushToNotion(business);
    setIsSyncing(false);
    if (res.synced) {
      toast.success(`Preview link ready for ${business.business_name}`);
    } else if (res.previewUrl) {
      toast.info('Preview link generated (local mode)');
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

  const handleCopyPitch = () => {
    navigator.clipboard.writeText(pitchDraft);
    setCopiedPitch(true);
    toast.success('Pitch copied');
    setTimeout(() => setCopiedPitch(false), 1800);
  };

  const handleWhatsApp = () => {
    if (!business.phone) {
      handleCopyPitch();
      return;
    }
    const digits = business.phone.replace(/\D/g, '');
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(pitchDraft)}`, '_blank');
    logOutreachEvent(business.id, { channel: 'whatsapp', notes: 'Opened WhatsApp from business profile' });
  };

  return (
    <div className="space-y-5 max-w-[1320px]">
      {/* Top Back Row + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {backLabel}</span>
          </button>

          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shrink-0"
            style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-ink)' }}
          >
            {initials(business.business_name)}
          </div>

          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight truncate" style={{ color: 'var(--q-ink)' }}>
              {business.business_name}
            </h1>
            <div className="text-xs flex flex-wrap items-center gap-2" style={{ color: 'var(--q-muted)' }}>
              <span>{business.category}</span>
              <span>·</span>
              <span>{business.city || 'Local'}</span>
              <span>·</span>
              <span className="font-mono font-semibold" style={{ color: 'var(--q-warn)' }}>
                {business.rating}★ ({business.reviews_count} reviews)
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.business_name + ' ' + (business.city || ''))}`}
            target="_blank"
            rel="noreferrer"
            className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Google Maps</span>
          </a>

          {existingSiteUrl && (
            <a
              href={existingSiteUrl}
              target="_blank"
              rel="noreferrer"
              className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Open website</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => toggleInterested(business.id)}
            className="q-btn h-8 px-3 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5"
            style={
              business.is_interested
                ? { backgroundColor: 'rgba(245, 158, 11, 0.14)', borderColor: '#f59e0b', color: '#d97706' }
                : undefined
            }
          >
            <Star className={`w-3.5 h-3.5 ${business.is_interested ? 'fill-current' : ''}`} />
            <span>{business.is_interested ? 'Starred' : 'Star'}</span>
          </button>

          <button
            type="button"
            disabled={isOsinting}
            onClick={() => {
              osintLead(business, true);
              onGoToResearch(business);
            }}
            className="q-btn h-8 px-3 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Radar className={`w-3.5 h-3.5 ${isOsinting ? 'animate-spin' : ''}`} />
            <span>Find details</span>
          </button>

          <button
            type="button"
            onClick={() => {
              selectAllBulk([business.id]);
              onGoToOutreach(business);
            }}
            className="q-cta h-8 px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Start outreach</span>
          </button>
        </div>
      </div>

      {/* Connected 4-Metric Contact Strip */}
      <div
        className="q-card rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x overflow-hidden"
        style={{ borderColor: 'var(--q-border)' }}
      >
        <div className="px-4 py-3.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
            <Phone className="w-3 h-3" /> Phone / WhatsApp
          </div>
          <div className="text-sm font-mono font-semibold mt-1 break-all" style={{ color: 'var(--q-ink)' }}>
            {business.phone || 'Not listed'}
          </div>
        </div>

        <div className="px-4 py-3.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
            <Mail className="w-3 h-3" /> Email
          </div>
          <div className="text-sm font-mono font-semibold mt-1 break-all" style={{ color: business.email ? 'var(--q-ok)' : 'var(--q-danger)' }}>
            {business.email || 'Not found yet'}
          </div>
        </div>

        <div className="px-4 py-3.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
            <Globe className="w-3 h-3" /> Website
          </div>
          <div className="text-sm font-semibold mt-1 truncate" style={{ color: hasNoWeb ? 'var(--q-danger)' : 'var(--q-info)' }}>
            {existingSiteUrl ? (
              <a
                href={existingSiteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:underline max-w-full"
              >
                <span className="truncate">{business.website?.replace(/^https?:\/\/(www\.)?/, '')}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ) : (
              'No official website'
            )}
          </div>
        </div>

        <div className="px-4 py-3.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Opportunity score</div>
          <div className="text-sm font-mono font-semibold mt-1" style={{ color: 'var(--q-ink)' }}>
            {business.opportunity_score || 50} / 100
          </div>
        </div>
      </div>

      {/* Spacious 2-Column Profile Body */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-5 items-start">
        {/* Left Column: Preview Link, Location/Hours, Detected Gaps */}
        <div className="space-y-4">
          {/* Personalized Preview Link */}
          <div className="q-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--q-ink)' }}>
                  <span>Personalized Website Preview Link</span>
                  {(Number(business.preview_opens) || 0) > 0 && (
                    <span
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: (Number(business.preview_opens) || 0) >= 2 ? 'var(--q-danger-soft)' : 'var(--q-warn-soft)',
                        color: (Number(business.preview_opens) || 0) >= 2 ? 'var(--q-danger)' : 'var(--q-warn)',
                        border: `1px solid ${(Number(business.preview_opens) || 0) >= 2 ? 'var(--q-danger-border)' : 'var(--q-warn-border)'}`
                      }}
                    >
                      {(Number(business.preview_opens) || 0) >= 2 ? `Opened ${business.preview_opens}x — Hot` : 'Opened 1x'}
                    </span>
                  )}
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
                  {business.last_opened_at
                    ? `Last opened by client: ${new Date(business.last_opened_at).toLocaleString()}`
                    : 'Syncs this business to Notion and creates a unique 14-day expiring template preview.'}
                </p>
              </div>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncNotion}
                className="q-cta h-8 px-3 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{isSyncing ? 'Syncing...' : (business.preview_url ? 'Re-sync Notion' : 'Generate link')}</span>
              </button>
            </div>

            {business.preview_url ? (
              <div
                className="p-3 rounded-xl flex flex-wrap items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
              >
                <a
                  href={business.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono truncate hover:underline"
                  style={{ color: 'var(--q-accent)' }}
                >
                  {business.preview_url}
                </a>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyPreview}
                    className="q-btn h-7 px-2.5 rounded-[7px] text-xs font-medium inline-flex items-center gap-1"
                  >
                    {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href={business.preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="q-btn h-7 px-2.5 rounded-[7px] text-xs font-medium inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
            ) : (
              <div
                className="p-3 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
              >
                No preview link generated yet. Click <strong>Generate link</strong> to create one.
              </div>
            )}
          </div>

          {/* Detected Gaps */}
          {Array.isArray(business.gaps) && business.gaps.length > 0 && (
            <div className="q-card rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                Detected Website &amp; Growth Gaps
              </h2>
              <div className="space-y-2.5">
                {business.gaps.map((g, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl"
                    style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
                  >
                    <div className="text-xs font-semibold flex items-center gap-2" style={{ color: 'var(--q-ink)' }}>
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: g.severity === 'critical' ? 'var(--q-danger)' : g.severity === 'warning' ? 'var(--q-warn)' : 'var(--q-info)'
                        }}
                      />
                      <span>{g.title}</span>
                    </div>
                    <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--q-muted)' }}>
                      {g.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Location & Hours */}
          <div className="q-card rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                <MapPin className="w-3.5 h-3.5" /> Address
              </div>
              <div className="text-xs font-medium mt-1 leading-relaxed" style={{ color: 'var(--q-ink)' }}>
                {business.address || business.city || 'Not listed'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                <Clock className="w-3.5 h-3.5" /> Business Hours
              </div>
              <div className="text-xs font-medium mt-1" style={{ color: 'var(--q-ink)' }}>
                {business.hours || 'Not listed'}
              </div>
            </div>
            <div className="sm:col-span-2 pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
              <div className="text-[11px] font-medium mb-1.5" style={{ color: 'var(--q-muted)' }}>
                Social Profiles
              </div>
              <SocialIconsRow business={business} showLabels />
            </div>
            <div className="sm:col-span-2 pt-3 space-y-2" style={{ borderTop: '1px solid var(--q-border)' }}>
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>
                  Research Notes
                </div>
                <button
                  type="button"
                  disabled={savingNotes || notesDraft === (business.notes || '')}
                  onClick={async () => {
                    setSavingNotes(true);
                    await updateLeadNotes(business.id, notesDraft);
                    setSavingNotes(false);
                  }}
                  className="q-btn h-6 px-2.5 rounded-[6px] text-[11px] font-semibold disabled:opacity-40"
                >
                  {savingNotes ? 'Saving...' : 'Save Note'}
                </button>
              </div>
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={3}
                placeholder="Jot down why this lead is interesting or what to research later..."
                className="q-input w-full p-2.5 rounded-lg text-xs outline-none resize-y"
              />
            </div>
          </div>
        </div>

        {/* Right Column: Instant Quick Pitch Composer */}
        <div className="q-card rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Quick Pitch</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
              Send directly or open in full multi-channel Outreach.
            </p>
          </div>

          <textarea
            value={pitchDraft}
            onChange={(e) => setPitchDraft(e.target.value)}
            rows={10}
            className="q-input w-full p-3 rounded-xl text-xs leading-relaxed outline-none resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleCopyPitch}
              className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium inline-flex items-center gap-1.5"
            >
              {copiedPitch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPitch ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={handleWhatsApp}
              className="q-cta h-8 px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
