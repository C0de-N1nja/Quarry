'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import {
  DISPOSITIONS,
  DispositionId,
  getLeadDispositions,
  getDispositionStyle,
  hasFlag
} from '@/constants/dispositions';
import {
  getTouchCount,
  isFollowUpDue,
  getFollowUpInfo,
  getStageBadge,
  isClientLead,
  isRepliedLead,
  isLostLead
} from '@/constants/crmStatus';
import { openWhatsAppChat, isQuarryCompanionInstalled } from '@/utils/whatsappLauncher';
import {
  WARMUP_TIERS,
  WarmupTier,
  WhatsAppSafetyState,
  loadWhatsAppSafetyState,
  saveWhatsAppSafetyState,
  recordWhatsAppColdSend,
  getCooldownRemainingSeconds,
  formatCooldown,
  buildSafeWhatsAppOpener,
  buildSafeWhatsAppLinkReply
} from '@/utils/whatsappSafeMode';
import {
  CloudUpload,
  Copy,
  Check,
  ExternalLink,
  Send,
  Mail,
  Loader2,
  ArrowRight,
  Star,
  RotateCcw,
  FileEdit,
  Search,
  Eye,
  Flag,
  ChevronDown,
  X,
  ShieldCheck,
  ShieldAlert,
  Shuffle,
  MessageSquare,
  Award
} from 'lucide-react';

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email (SMTP)' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' }
] as const;

type ChannelId = typeof CHANNELS[number]['id'];

interface OutreachScreenProps {
  onInspect?: (lead: BusinessItem) => void;
  onEditTemplates?: () => void;
}

export function OutreachScreen({ onInspect, onEditTemplates }: OutreachScreenProps) {
  const {
    searchResult,
    leads,
    activeCampaignId,
    bulkSelectedIds,
    bulkSyncPreviews,
    logOutreachEvent,
    toggleInterested,
    toggleLeadFlag,
    updateLeadStage
  } = useQuarry();

  const allLeads = useMemo(() => {
    if (bulkSelectedIds.size > 0) {
      const merged = [...(searchResult?.businesses || []), ...leads];
      const seen = new Set<string>();
      return merged.filter(b => {
        const key = String(b.id);
        if (!bulkSelectedIds.has(b.id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (searchResult?.businesses && searchResult.businesses.length > 0) {
      return searchResult.businesses;
    }
    if (activeCampaignId) {
      return leads.filter(l => Number(l.campaign_id) === Number(activeCampaignId));
    }
    return leads;
  }, [searchResult, leads, activeCampaignId, bulkSelectedIds]);

  const baseQueueLeads = allLeads;

  const hasChannelContact = (b: any, ch: ChannelId) => {
    const sp = (b?.social_profiles && typeof b.social_profiles === 'object' ? b.social_profiles : {}) as Record<string, any>;
    if (ch === 'whatsapp') return Boolean(b?.phone);
    if (ch === 'email') return Boolean(b?.email);
    if (ch === 'instagram') return Boolean(b?.instagram_url || sp.instagram);
    if (ch === 'facebook') return Boolean(b?.facebook_url || sp.facebook);
    if (ch === 'linkedin') return Boolean(sp.linkedin);
    return true;
  };

  const isChannelBlockedByFlag = (b: any, ch: ChannelId) => {
    if (b?.opted_out || hasFlag(b?.tags, 'do_not_contact') || hasFlag(b?.tags, 'not_interested')) {
      return true;
    }
    if (ch === 'whatsapp' && (hasFlag(b?.tags, 'not_on_whatsapp') || hasFlag(b?.tags, 'wrong_number'))) {
      return true;
    }
    if (ch === 'email' && hasFlag(b?.tags, 'email_bounced')) {
      return true;
    }
    if ((ch === 'instagram' || ch === 'facebook' || ch === 'linkedin') && hasFlag(b?.tags, 'dm_closed')) {
      return true;
    }
    return false;
  };

  const isChannelReady = (b: any, ch: ChannelId) =>
    hasChannelContact(b, ch) &&
    !isChannelBlockedByFlag(b, ch) &&
    !isClientLead(b) &&
    !isLostLead(b);

  const [channel, setChannel] = useState<ChannelId>('whatsapp');
  const [queueFilter, setQueueFilter] = useState<'all' | 'due' | 'ready' | 'replied' | 'starred' | 'not_sent' | 'needs_sync' | 'flagged'>('all');
  const [queueSearch, setQueueSearch] = useState('');
  const [touchStep, setTouchStep] = useState<'initial' | 'send_link' | 'followup' | 'followup_3' | 'opened'>('initial');
  const [tone, setTone] = useState<'elevator' | 'template' | 'short' | 'problem' | 'friendly'>('elevator');
  const [autoOpenOnApprove, setAutoOpenOnApprove] = useState(false);
  const [flagMenuOpen, setFlagMenuOpen] = useState(false);
  const flagMenuRef = useRef<HTMLDivElement>(null);
  const [variationOffset, setVariationOffset] = useState(0);
  const [waSafety, setWaSafety] = useState<WhatsAppSafetyState>({
    date: '',
    count: 0,
    lastSentAt: null,
    lastLeadId: null,
    tier: 'new',
    safeMode: true
  });
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    const loaded = loadWhatsAppSafetyState();
    setWaSafety(loaded);
    setCooldownSec(getCooldownRemainingSeconds(loaded));
  }, []);

  useEffect(() => {
    if (channel !== 'whatsapp' && touchStep === 'send_link') {
      setTouchStep('initial');
    }
  }, [channel, touchStep]);

  useEffect(() => {
    const update = () => setCooldownSec(getCooldownRemainingSeconds(waSafety));
    update();
    if (!waSafety.lastSentAt) return;
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [waSafety]);

  const updateWaSafety = (patch: Partial<WhatsAppSafetyState>) => {
    setWaSafety(prev => {
      const next = { ...prev, ...patch };
      saveWhatsAppSafetyState(next);
      return next;
    });
  };

  const queueLeads = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    const filtered = baseQueueLeads.filter(b => {
      if (q) {
        const hay = `${b.business_name || ''} ${b.city || ''} ${b.phone || ''} ${b.email || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (queueFilter === 'due' && !isFollowUpDue(b)) return false;
      if (queueFilter === 'ready' && !isChannelReady(b, channel)) return false;
      if (queueFilter === 'replied' && !isRepliedLead(b)) return false;
      if (queueFilter === 'starred' && !b.is_interested) return false;
      if (queueFilter === 'not_sent' && (getTouchCount(b) > 0 || isClientLead(b) || isRepliedLead(b) || isLostLead(b))) return false;
      if (queueFilter === 'needs_sync' && Boolean(b.preview_url)) return false;
      if (queueFilter === 'flagged' && getLeadDispositions(b.tags).length === 0 && !b.opted_out) return false;
      return true;
    });

    // Fixed, never-jumping checklist order (id ASC) so leads stay in their exact row
    // when approved/flagged AND keep the exact same order after closing and reopening Quarry.
    return [...filtered].sort((a, b) => {
      const idDiff = Number(a.id) - Number(b.id);
      if (Number.isFinite(idDiff) && idDiff !== 0) return idDiff;
      return String(a.id).localeCompare(String(b.id));
    });
  }, [baseQueueLeads, queueFilter, queueSearch, channel]);

  const dueCount = useMemo(
    () => baseQueueLeads.filter(b => isFollowUpDue(b)).length,
    [baseQueueLeads]
  );

  const repliedCount = useMemo(
    () => baseQueueLeads.filter(b => isRepliedLead(b)).length,
    [baseQueueLeads]
  );

  const flaggedCount = useMemo(
    () => baseQueueLeads.filter(b => getLeadDispositions(b.tags).length > 0 || Boolean(b.opted_out)).length,
    [baseQueueLeads]
  );

  const sentCount = useMemo(
    () => baseQueueLeads.filter(b => b.status === 'messaged' || b.status === 'replied' || b.status === 'won').length,
    [baseQueueLeads]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const didAutoJumpInitialRef = useRef(false);
  const [renderedMap, setRenderedMap] = useState<Record<string, any>>({});
  const [draftSubject, setDraftSubject] = useState('');
  const [draftText, setDraftText] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [isSendingSingle, setIsSendingSingle] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [companionReady, setCompanionReady] = useState(false);

  useEffect(() => {
    if (isQuarryCompanionInstalled()) {
      setCompanionReady(true);
    }
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'QUARRY_COMPANION_READY') {
        setCompanionReady(true);
      }
    };
    window.addEventListener('message', onMsg);
    window.postMessage({ type: 'QUARRY_COMPANION_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (activeIndex >= queueLeads.length && queueLeads.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, queueLeads.length]);

  // On initial load of Outreach, land cursor on the first unsent ready lead so you pick up where you left off
  useEffect(() => {
    if (didAutoJumpInitialRef.current || queueLeads.length === 0) return;
    didAutoJumpInitialRef.current = true;
    const firstUnsentIdx = queueLeads.findIndex(
      b => getTouchCount(b) === 0 && !isChannelBlockedByFlag(b, channel) && !isClientLead(b) && !isLostLead(b)
    );
    if (firstUnsentIdx > 0) {
      setActiveIndex(firstUnsentIdx);
    }
  }, [queueLeads, channel]);

  const activeLead = queueLeads[activeIndex] || queueLeads[0] || null;

  useEffect(() => {
    fetch('/api/templates/email-status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setSmtpReady(Boolean(d?.configured)))
      .catch(() => {});
  }, []);

  // Render messages for queue leads whenever channel or queue changes
  useEffect(() => {
    if (queueLeads.length === 0) return;
    fetch('/api/templates/render-messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: queueLeads, channel })
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.items && Array.isArray(data.items)) {
          const map: Record<string, any> = {};
          for (const it of data.items) map[String(it.id)] = it;
          setRenderedMap(map);
        }
      })
      .catch(() => {});
  }, [queueLeads, channel]);

  const buildProblemSummary = (lead: any) => {
    const noWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;
    if (noWeb) return 'there is no official website linked on your Google Maps profile yet';
    const issues: string[] = [];
    if (lead.sig_ad_leaking === 'problem') issues.push('your paid ads are sending traffic without quick conversion triggers');
    if (lead.sig_no_ssl === 'problem') issues.push('the site is missing HTTPS security');
    if (lead.sig_not_mobile === 'problem') issues.push('the site is not optimized for mobile visitors');
    if (lead.sig_no_booking === 'problem') issues.push('there is no online booking option');
    if (lead.sig_no_form === 'problem') issues.push('there is no quick contact form');
    if (lead.sig_outdated === 'problem') issues.push('the website design looks outdated');
    if (issues.length > 0) return issues.slice(0, 2).join(' and ');
    return 'visitors on mobile do not have a fast one-tap way to book or message you';
  };

  const getInitialDraft = (
    lead: any,
    stepOverride: 'initial' | 'send_link' | 'followup' | 'followup_3' | 'opened' = touchStep,
    toneOverride: 'elevator' | 'template' | 'short' | 'problem' | 'friendly' = tone,
    variationOverride: number = variationOffset
  ) => {
    if (!lead) return { subject: '', body: '' };
    const hit = renderedMap[String(lead.id)];
    const name = lead.business_name || 'your team';
    const city = lead.city || 'your area';
    const link = lead.preview_url || '[Click Generate Unique Link to insert preview URL]';
    const opens = Number(lead.preview_opens) || 0;
    const noWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;

    if (stepOverride === 'send_link') {
      return {
        subject: `Preview link for ${name}`,
        body: buildSafeWhatsAppLinkReply({
          leadId: lead.id,
          name,
          city,
          rating: lead.rating,
          reviewsCount: lead.reviews_count,
          noWeb,
          gapSummary: buildProblemSummary(lead),
          previewLink: link,
          tone: toneOverride,
          variationOffset: variationOverride
        })
      };
    }

    if (stepOverride === 'followup') {
      return {
        subject: `Quick follow-up on ${name}'s website preview`,
        body: `Hi ${name} team,\n\nJust bumping this in case it got buried. I put together a quick website preview tailored to ${name} here:\n${link}\n\nHappy to tweak anything or connect it to your domain if you like the direction. Worth a quick look?`
      };
    }

    if (stepOverride === 'followup_3') {
      return {
        subject: `Last note about ${name}'s preview`,
        body: `Hi ${name} team,\n\nI will not keep bothering you after this. The custom website preview I built for ${name} is still live here if you ever want to take a quick look:\n${link}\n\nWishing you a great week either way!`
      };
    }

    if (stepOverride === 'opened') {
      const openPhrase = opens > 1 ? `a few times` : `recently`;
      return {
        subject: `Thoughts on the ${name} preview?`,
        body: `Hi ${name} team,\n\nSaw that someone on your side checked out the ${name} website preview ${openPhrase}:\n${link}\n\nDid you want any changes to the services, photos, or booking button before we connect it to your domain?`
      };
    }

    // WhatsApp Anti-Ban Safe Mode: zero external URL in Message #1 + automatic per-lead variation
    if (channel === 'whatsapp' && waSafety.safeMode) {
      return {
        subject: `Quick question for ${name}`,
        body: buildSafeWhatsAppOpener({
          leadId: lead.id,
          name,
          city,
          rating: lead.rating,
          reviewsCount: lead.reviews_count,
          noWeb,
          gapSummary: buildProblemSummary(lead),
          previewLink: link,
          tone: toneOverride,
          variationOffset: variationOverride
        })
      };
    }

    if (toneOverride === 'elevator') {
      if (channel === 'email') {
        if (noWeb) {
          return {
            subject: `Built a quick site for ${name}`,
            body: `Hi ${name} team,\n\nSaw you have ${lead.rating}★ across ${lead.reviews_count || 0} Google reviews in ${city}, but no official website linked on Google Maps yet.\n\nI went ahead and built a working preview site for ${name} so you can see how it looks on mobile:\n${link}\n\nHappy to customize it with your photos/services and put it live if you like it. Worth a quick look?\n\nBest,\nRehan`
          };
        }
        const gap = buildProblemSummary(lead);
        const scorePart = lead.audit_overall_score !== null && lead.audit_overall_score !== undefined
          ? ` (score: ${lead.audit_overall_score}/100)`
          : '';
        return {
          subject: `Quick idea for ${name}`,
          body: `Hi ${name} team,\n\nI noticed your strong ${lead.rating}★ rating in ${city}, but when I checked your website I spotted that ${gap}${scorePart}, which makes mobile visitors drop off before booking.\n\nI already put together a faster, mobile-ready preview for ${name} so you can see how it could look:\n${link}\n\nWant me to tweak anything on it or connect it to your domain?\n\nBest,\nRehan`
        };
      }

      if (noWeb) {
        return {
          subject: `Missing local bookings for ${name} (${city})`,
          body: `Hey ${name} team, I noticed you have ${lead.rating}★ in ${city} but no official website on Google, which means high-intent local customers searching online are going straight to your competitors every week. I already built a working preview for you here: ${link} - I can help you launch it if you want.`
        };
      }
      const gap = buildProblemSummary(lead);
      return {
        subject: `Quick revenue leak I spotted on ${name}'s site`,
        body: `Hey ${name} team, I noticed your website in ${city} is losing ready-to-book visitors every month because ${gap}. I put together a faster, conversion-ready preview for ${name} here: ${link} - I can help you fix that if you want.`
      };
    }

    if (toneOverride === 'short') {
      return {
        subject: `Built a quick site preview for ${name}`,
        body: `Hi ${name} team, saw your ${lead.rating}★ rating in ${city} and built a working website preview for you:\n${link}\n\nWant me to connect it to your domain this week?`
      };
    }

    if (toneOverride === 'problem') {
      const gap = buildProblemSummary(lead);
      return {
        subject: `Noticed a quick win for ${name} (${city})`,
        body: `Hi ${name} team,\n\nI was looking at top-rated businesses in ${city} (${lead.rating}★ across ${lead.reviews_count} Google reviews) and noticed ${gap}.\n\nI mocked up a faster, mobile-ready version for ${name} so you can see the difference:\n${link}\n\nWould you like me to set this live for you?`
      };
    }

    if (toneOverride === 'friendly') {
      return {
        subject: `Hey ${name} team, made something for you`,
        body: `Hey ${name} team!\n\nLoved seeing your ${lead.rating}★ reviews in ${city}. I put together a fresh website concept using your real details just to show what is possible:\n${link}\n\nTake a look whenever you have 30 seconds and let me know what you think!`
      };
    }

    const subject = hit?.subject || `Quick website preview for ${name}`;
    const body = hit?.body || `Hi ${name} team,\n\nI noticed your listing has ${lead.rating}★ across ${lead.reviews_count} Google reviews, and I built a custom website preview for your business:\n${link}\n\nWould you like me to connect it to your domain this week?`;
    return { subject, body };
  };

  useEffect(() => {
    if (!activeLead) return;
    setVariationOffset(0);
    const touches = getTouchCount(activeLead);
    if ((Number(activeLead.preview_opens) || 0) > 0) {
      setTouchStep('opened');
    } else if (isRepliedLead(activeLead) && channel === 'whatsapp') {
      setTouchStep('send_link');
    } else if (touches >= 2) {
      setTouchStep('followup_3');
    } else if (touches === 1) {
      setTouchStep('followup');
    } else {
      setTouchStep('initial');
    }
  }, [activeLead?.id]);

  useEffect(() => {
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, variationOffset);
    setDraftSubject(subject);
    setDraftText(body);
  }, [activeLead, renderedMap, touchStep, tone, channel, waSafety.safeMode, variationOffset]);

  const handleResetDraft = () => {
    if (!activeLead) return;
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, variationOffset);
    setDraftSubject(subject);
    setDraftText(body);
    toast.success('Draft restored');
  };

  const handleShuffleWording = () => {
    if (!activeLead) return;
    const nextOffset = variationOffset + 1;
    setVariationOffset(nextOffset);
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, nextOffset);
    setDraftSubject(subject);
    setDraftText(body);
  };

  const handleSyncAll = async () => {
    if (queueLeads.length === 0) return;
    setIsSyncing(true);
    const tid = toast.loading(`Syncing ${queueLeads.length} preview links to Notion...`);
    const res = await bulkSyncPreviews(queueLeads);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else if (res.generatedCount > 0 && res.syncedCount === 0) {
      toast.error('0 leads synced to Notion! Add your Notion API key in Settings (or .env) so live preview links load client details.', { id: tid });
    } else {
      toast.success(`Synced ${res.syncedCount} / ${res.generatedCount} unique preview links to Notion`, { id: tid });
    }
  };

  const handleSyncActiveLead = async () => {
    if (!activeLead) return;
    setIsSyncing(true);
    const tid = toast.loading(`Generating preview link for ${activeLead.business_name}...`);
    const res = await bulkSyncPreviews([activeLead], activeLead.category || undefined);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else {
      toast.success(`Preview link ready for ${activeLead.business_name}`, { id: tid });
    }
  };

  const handleAutoSendEmails = async () => {
    if (queueLeads.length === 0) return;
    setIsSendingBulk(true);
    const tid = toast.loading(`Sending personalized emails to ${queueLeads.length} leads via SMTP...`);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: queueLeads, dryRun: !smtpReady })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Bulk email failed');
      toast.success(
        smtpReady
          ? `Sent ${data.sentCount} emails (${data.skippedCount} skipped)`
          : `Dry-run complete: ${data.sentCount} emails ready (add SMTP in server/.env to send live)`,
        { id: tid }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Bulk email send failed', { id: tid });
    } finally {
      setIsSendingBulk(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(draftText);
    setCopied(true);
    toast.success('Message copied');
    setTimeout(() => setCopied(false), 1600);
  };

  const getSocialUrlForChannel = (lead: any, ch: ChannelId): string | null => {
    if (!lead) return null;
    const sp = (lead.social_profiles && typeof lead.social_profiles === 'object' ? lead.social_profiles : {}) as Record<string, any>;
    const raw =
      ch === 'instagram' ? (lead.instagram_url || sp.instagram)
      : ch === 'facebook' ? (lead.facebook_url || sp.facebook)
      : ch === 'linkedin' ? sp.linkedin
      : null;
    if (!raw || typeof raw !== 'string') return null;
    return raw.startsWith('http') ? raw : `https://${raw}`;
  };

  const checkAndRecordWhatsAppColdSend = (leadId: string | number) => {
    if (channel !== 'whatsapp' || touchStep !== 'initial') return;
    const tierCfg = WARMUP_TIERS[waSafety.tier] || WARMUP_TIERS.new;
    const remaining = getCooldownRemainingSeconds(waSafety);
    const isSameLeadRecently =
      waSafety.lastLeadId === String(leadId) &&
      waSafety.lastSentAt !== null &&
      Date.now() - waSafety.lastSentAt < 90_000;

    if (!isSameLeadRecently) {
      if (waSafety.count >= tierCfg.dailyCap) {
        toast.warning(
          `WhatsApp daily warmup cap reached (${waSafety.count}/${tierCfg.dailyCap}). Consider using Email or Social for the rest of today.`
        );
      } else if (remaining > 0) {
        toast.warning(
          `WhatsApp pacing guard: wait ~${formatCooldown(remaining)} before starting another new chat to avoid restrictions.`
        );
      }
    }

    setWaSafety(prev => recordWhatsAppColdSend(prev, leadId));
  };

  const handleOpenChannel = async () => {
    if (!activeLead) return;
    const hit = renderedMap[String(activeLead.id)];

    if (channel === 'whatsapp') {
      if (activeLead.phone || hit?.launchUrl) {
        checkAndRecordWhatsAppColdSend(activeLead.id);
        await openWhatsAppChat(activeLead.phone || '', draftText, hit?.launchUrl);
        return;
      }
      navigator.clipboard.writeText(draftText);
      toast.info(`No phone number on file for ${activeLead.business_name}. Message copied instead (use the "Ready" filter to hide leads without a phone).`);
      return;
    }

    if (channel === 'email') {
      if (activeLead.email) {
        const subj = encodeURIComponent(draftSubject || `Website preview for ${activeLead.business_name}`);
        window.open(`mailto:${activeLead.email}?subject=${subj}&body=${encodeURIComponent(draftText)}`, '_blank');
        return;
      }
      navigator.clipboard.writeText(draftText);
      toast.info(`No email address on file for ${activeLead.business_name}. Message copied instead.`);
      return;
    }

    // Instagram / Facebook / LinkedIn do not support URL-prefilled DMs; copy first so Ctrl+V pastes immediately
    const socialUrl = getSocialUrlForChannel(activeLead, channel) || hit?.launchUrl || null;
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
    if (socialUrl) {
      toast.success(`Message copied! Press Ctrl+V in ${channel} DM`);
      window.open(socialUrl, '_blank');
    } else {
      toast.info(`No ${channel} profile URL found yet (message copied)`);
    }
  };

  const handleSendSingleEmail = async () => {
    if (!activeLead) return;
    if (!activeLead.email) {
      toast.error('This lead has no email address yet');
      return;
    }
    if (!smtpReady) {
      toast.info('SMTP is not configured in .env. Opening your default mail app instead.');
      handleOpenChannel();
      return;
    }
    setIsSendingSingle(true);
    const tid = toast.loading(`Sending email to ${activeLead.email}...`);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: [activeLead],
          subject: draftSubject,
          body: draftText,
          delayMs: 0,
          dryRun: false
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success || data.failedCount > 0) {
        const reason = data?.results?.[0]?.error || data?.error || 'Could not send email';
        throw new Error(reason);
      }
      const meta = resolveTouchMetadata();
      logOutreachEvent(activeLead.id, {
        channel: 'email',
        notes: `Sent via SMTP (${touchStep}): ${draftSubject}`,
        touchStep: meta.num,
        followUpDays: meta.days
      });
      toast.success(`Email sent to ${activeLead.email} (${meta.label})`, { id: tid });
      if (activeIndex < queueLeads.length - 1) {
        setActiveIndex(activeIndex + 1);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send email', { id: tid });
    } finally {
      setIsSendingSingle(false);
    }
  };

  const resolveTouchMetadata = () => {
    if (touchStep === 'initial') return { num: 1, days: 3, label: 'Msg 1 sent (follow-up in 3d)' };
    if (touchStep === 'send_link') return { num: 2, days: 4, label: 'Preview link sent (Msg 2)' };
    if (touchStep === 'followup') return { num: 2, days: 4, label: 'Msg 2 sent (follow-up in 4d)' };
    if (touchStep === 'followup_3') return { num: 3, days: 0, label: 'Msg 3 sent (sequence complete)' };
    const nextNum = Math.max(2, getTouchCount(activeLead) + 1);
    return { num: nextNum, days: 3, label: `Opened-link follow-up sent (Msg ${nextNum})` };
  };

  const handleSendAndNext = async () => {
    if (!activeLead) return;
    if (autoOpenOnApprove) {
      await handleOpenChannel();
    } else if (channel === 'whatsapp') {
      checkAndRecordWhatsAppColdSend(activeLead.id);
    }
    const meta = resolveTouchMetadata();
    logOutreachEvent(activeLead.id, {
      channel,
      notes: `Sent via ${channel} (${touchStep})`,
      touchStep: meta.num,
      followUpDays: meta.days
    });
    toast.success(`${activeLead.business_name}: ${meta.label}`);
    // On 'Unsent' filter the approved lead drops out so activeIndex already points to the next lead;
    // on 'All' / 'Ready' it stays right in its row with its 'Msg 1 Sent' badge, so advance +1.
    if (queueFilter !== 'not_sent' && activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    }
  };

  const handleSkip = () => {
    if (activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    } else if (queueLeads.length > 0) {
      setActiveIndex(0);
    }
  };

  const quickFlagForChannel: { id: DispositionId; label: string } =
    channel === 'whatsapp'
      ? { id: 'not_on_whatsapp', label: 'Not on WhatsApp' }
      : channel === 'email'
        ? { id: 'email_bounced', label: 'Email Bounced' }
        : { id: 'dm_closed', label: 'DMs Closed' };

  const handleToggleFlag = async (flagId: DispositionId) => {
    if (!activeLead) return;
    setFlagMenuOpen(false);
    const added = await toggleLeadFlag(activeLead.id, flagId);
    if (!added) return;

    const blocksCurrentChannel =
      flagId === 'not_interested' ||
      flagId === 'do_not_contact' ||
      (channel === 'whatsapp' && (flagId === 'not_on_whatsapp' || flagId === 'wrong_number')) ||
      (channel === 'email' && flagId === 'email_bounced') ||
      ((channel === 'instagram' || channel === 'facebook' || channel === 'linkedin') && flagId === 'dm_closed');

    // If queueFilter === 'ready' and this flag blocks the active channel, the lead drops
    // out of queueLeads automatically; otherwise it stays in its row and we advance +1.
    if (!(queueFilter === 'ready' && blocksCurrentChannel) && activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    }
  };

  useEffect(() => {
    setFlagMenuOpen(false);
  }, [activeLead?.id, channel]);

  useEffect(() => {
    if (!flagMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (flagMenuRef.current && !flagMenuRef.current.contains(e.target as Node)) {
        setFlagMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFlagMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [flagMenuOpen]);

  // WarmyBiz-style keyboard shortcuts: [A] Approve & Next, [S] Skip, [C] Copy (only when not typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a') { e.preventDefault(); handleSendAndNext(); }
      else if (k === 's') { e.preventDefault(); handleSkip(); }
      else if (k === 'c') { e.preventDefault(); handleCopy(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeHasNoWeb = activeLead
    ? (activeLead.has_no_website === true || activeLead.has_no_website === 1 || !activeLead.website)
    : false;

  const activeWhyReasons = useMemo(() => {
    if (!activeLead) return [];
    const reasons: string[] = [`${activeLead.rating}★ across ${activeLead.reviews_count} Google reviews`];
    if (activeHasNoWeb) {
      reasons.push('No official website linked on Google Maps');
    } else {
      if (activeLead.sig_ad_leaking === 'problem') reasons.push('Running ads with leaking conversion');
      if (activeLead.sig_no_ssl === 'problem') reasons.push('No HTTPS / SSL');
      if (activeLead.sig_not_mobile === 'problem') reasons.push('Not mobile friendly');
      if (activeLead.sig_outdated === 'problem') reasons.push('Outdated website');
      if (activeLead.sig_no_booking === 'problem') reasons.push('No online booking');
      if (activeLead.sig_no_form === 'problem') reasons.push('No contact form');
      if (activeLead.sig_diy_builder === 'problem') reasons.push('Built on DIY builder');
      if (reasons.length === 1) {
        reasons.push(
          activeLead.audit_problems_count
            ? `${activeLead.audit_problems_count} website growth gaps detected`
            : 'Website missing instant booking / conversion triggers'
        );
      }
    }
    return reasons;
  }, [activeLead, activeHasNoWeb]);

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Outreach
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Review every personalized message and preview link before sending. Nothing sends until you approve it.
          </p>
        </div>

        {baseQueueLeads.length > 0 && (
          <div
            className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs"
            style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
          >
            <span className="font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>
              {sentCount} / {baseQueueLeads.length} sent
            </span>
            <div className="w-20 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.round((sentCount / Math.max(1, baseQueueLeads.length)) * 100)}%`,
                  backgroundColor: 'var(--q-ok)'
                }}
              />
            </div>
          </div>
        )}
      </div>
      {/* Channel Tabs + Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {CHANNELS.map(ch => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannel(ch.id)}
              className={`h-8 px-3 rounded-[7px] text-xs font-medium transition-colors ${
                channel === ch.id ? 'q-cta' : 'q-btn'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSyncing || queueLeads.length === 0}
            onClick={handleSyncAll}
            className="q-btn h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
            <span>Sync Previews ({queueLeads.length})</span>
          </button>

          {channel === 'email' && (
            <button
              type="button"
              disabled={isSendingBulk || queueLeads.length === 0}
              onClick={handleAutoSendEmails}
              className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSendingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              <span>{smtpReady ? 'Auto-Send All (SMTP)' : 'Preview Bulk Email'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Layout B: 3-Column Studio (Queue | Composer | Live Preview Card) */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr_320px] gap-4 items-start">
        {/* Col 1: Queue */}
        <div className="q-card rounded-[10px] overflow-hidden flex flex-col max-h-[540px]">
          <div
            className="px-3 py-2.5 space-y-2"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)' }}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
              <span>Queue ({queueLeads.length})</span>
              {queueLeads.length !== baseQueueLeads.length && (
                <span className="font-mono text-[10px]">of {baseQueueLeads.length}</span>
              )}
            </div>
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => { setQueueSearch(e.target.value); setActiveIndex(0); }}
                placeholder="Search queue..."
                className="q-input w-full h-7 pl-7 pr-2 rounded-[7px] text-[11px] outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'due', label: dueCount > 0 ? `Due Today (${dueCount})` : 'Due Today' },
                { id: 'ready', label: 'Ready' },
                { id: 'replied', label: repliedCount > 0 ? `Replied (${repliedCount})` : 'Replied' },
                { id: 'starred', label: '★' },
                { id: 'not_sent', label: 'Unsent' },
                { id: 'needs_sync', label: 'Unsynced' },
                { id: 'flagged', label: flaggedCount > 0 ? `Flagged (${flaggedCount})` : 'Flagged' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setQueueFilter(f.id as any); setActiveIndex(0); }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors ${
                    queueFilter === f.id ? 'q-cta' : 'q-btn'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--q-border)' }}>
            {queueLeads.length > 0 ? queueLeads.map((b, i) => {
              const isActive = i === activeIndex;
              const hasContact = hasChannelContact(b, channel);
              const flags = getLeadDispositions(b.tags);
              const stageBadge = getStageBadge(b);
              const followUp = getFollowUpInfo(b);
              return (
                <div
                  key={b.id}
                  onClick={() => setActiveIndex(i)}
                  className="px-3.5 py-2.5 cursor-pointer"
                  style={{
                    backgroundColor: isActive ? 'var(--q-accent-soft)' : 'transparent',
                    borderLeft: isActive ? '2px solid var(--q-accent)' : '2px solid transparent',
                    borderBottom: '1px solid var(--q-border)'
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                      {b.business_name}
                    </span>
                    {b.is_interested && <Star className="w-3 h-3 shrink-0 fill-current" style={{ color: '#f59e0b' }} />}
                  </div>
                  <div className="text-[11px] mt-0.5 flex items-center justify-between gap-1.5" style={{ color: 'var(--q-muted)' }}>
                    <span>{b.preview_url ? 'Link ready' : 'Needs sync'}</span>
                    {stageBadge.stage !== 'new' ? (
                      <span
                        className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full leading-none"
                        style={stageBadge.style}
                      >
                        {stageBadge.label}
                      </span>
                    ) : !hasContact ? (
                      <span style={{ color: 'var(--q-warn)' }}>No {channel}</span>
                    ) : null}
                  </div>
                  {followUp && (
                    <div
                      className="text-[10px] font-medium mt-0.5"
                      style={{ color: followUp.isDue ? 'var(--q-warn)' : 'var(--q-muted)' }}
                    >
                      {followUp.text}
                    </div>
                  )}
                  {flags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {flags.slice(0, 2).map(flag => (
                        <span
                          key={flag.id}
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full leading-none"
                          style={getDispositionStyle(flag.tone)}
                        >
                          {flag.shortLabel}
                        </span>
                      ))}
                      {flags.length > 2 && (
                        <span
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full leading-none"
                          style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}
                        >
                          +{flags.length - 2}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            }) : (
              <div className="p-6 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                No leads match this filter.
              </div>
            )}
          </div>
        </div>

        {/* Col 2: Message Composer */}
        <div className="q-card rounded-[10px] p-4 space-y-3">
          {activeLead ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-2.5" style={{ borderBottom: '1px solid var(--q-border)' }}>
                <div className="min-w-0 flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => toggleInterested(activeLead.id)}
                    title={activeLead.is_interested ? 'Remove from Starred' : 'Star for later research'}
                    className="mt-0.5 p-1 rounded hover:bg-[var(--q-hover)] shrink-0"
                    style={{ color: activeLead.is_interested ? '#f59e0b' : 'var(--q-muted)' }}
                  >
                    <Star className={`w-3.5 h-3.5 ${activeLead.is_interested ? 'fill-current' : ''}`} />
                  </button>
                  <div className="min-w-0">
                    {onInspect ? (
                      <button
                        type="button"
                        onClick={() => onInspect(activeLead)}
                        className="text-sm font-semibold truncate hover:underline text-left block max-w-full"
                        style={{ color: 'var(--q-ink)' }}
                        title="Open full business details"
                      >
                        {activeLead.business_name}
                      </button>
                    ) : (
                      <div className="text-sm font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                        {activeLead.business_name}
                      </div>
                    )}
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--q-muted)' }}>
                      {channel === 'email'
                        ? (activeLead.email || 'No email found yet')
                        : channel === 'whatsapp'
                          ? (activeLead.phone || 'No phone found yet')
                          : (getSocialUrlForChannel(activeLead, channel) || `No ${channel} profile URL found yet`)}
                    </div>
                    {getLeadDispositions(activeLead.tags).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5">
                        {getLeadDispositions(activeLead.tags).map(flag => (
                          <button
                            key={flag.id}
                            type="button"
                            onClick={() => toggleLeadFlag(activeLead.id, flag.id)}
                            title={`Click to remove "${flag.label}" flag`}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 hover:opacity-80 transition-opacity"
                            style={getDispositionStyle(flag.tone)}
                          >
                            <span>{flag.label}</span>
                            <X className="w-2.5 h-2.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateLeadStage(activeLead.id, isRepliedLead(activeLead) ? 'messaged' : 'replied')}
                    title={isRepliedLead(activeLead) ? 'Unmark Replied' : 'Mark this business as Replied (stops cold follow-ups)'}
                    className="q-btn h-7 px-2 rounded-[7px] text-[11px] font-medium flex items-center gap-1"
                    style={
                      isRepliedLead(activeLead)
                        ? { backgroundColor: 'var(--q-info-soft)', color: 'var(--q-info)', border: '1px solid var(--q-info-border)' }
                        : undefined
                    }
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>{isRepliedLead(activeLead) ? 'Replied' : 'Replied'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLeadStage(activeLead.id, isClientLead(activeLead) ? 'replied' : 'won')}
                    title={isClientLead(activeLead) ? 'Marked as Paying Client' : 'Mark this business as a Won Client'}
                    className="q-btn h-7 px-2 rounded-[7px] text-[11px] font-medium flex items-center gap-1"
                    style={
                      isClientLead(activeLead)
                        ? { backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }
                        : undefined
                    }
                  >
                    <Award className="w-3 h-3" />
                    <span>{isClientLead(activeLead) ? 'Client' : 'Mark Client'}</span>
                  </button>
                  {onInspect && (
                    <button
                      type="button"
                      onClick={() => onInspect(activeLead)}
                      className="q-btn h-7 px-2.5 rounded-[7px] text-[11px] font-medium flex items-center gap-1"
                      title="Open full business profile, socials, notes, and gaps"
                    >
                      <Eye className="w-3 h-3" />
                      <span>View details</span>
                    </button>
                  )}
                  {onEditTemplates && (
                    <button
                      type="button"
                      onClick={onEditTemplates}
                      className="q-btn h-7 px-2.5 rounded-[7px] text-[11px] font-medium flex items-center gap-1"
                      title="Edit default message templates in Preview pages"
                    >
                      <FileEdit className="w-3 h-3" />
                      <span>Edit template</span>
                    </button>
                  )}
                  <span
                    className="text-[11px] font-medium px-2.5 py-0.5 rounded-full capitalize"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    {channel}
                  </span>
                </div>
              </div>

              {/* WarmyBiz-style "Why them:" Rationale Strip */}
              <div
                className="px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-1.5"
                style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--q-ink)' }}>Why them:</span>
                <span style={{ color: 'var(--q-body)' }}>
                  {activeWhyReasons.join(' · ')}
                </span>
              </div>

              {/* WhatsApp Anti-Ban Safe Mode & Warmup Pacing Bar */}
              {channel === 'whatsapp' && (() => {
                const tierCfg = WARMUP_TIERS[waSafety.tier] || WARMUP_TIERS.new;
                const capReached = waSafety.count >= tierCfg.dailyCap;
                const hasUrlInFirstMsg = touchStep === 'initial' && /https?:\/\//i.test(draftText);
                return (
                  <div
                    className="px-3 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    style={{
                      backgroundColor: waSafety.safeMode ? 'var(--q-ok-soft)' : 'var(--q-warn-soft)',
                      border: `1px solid ${waSafety.safeMode ? 'var(--q-ok-border)' : 'var(--q-warn-border)'}`
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateWaSafety({ safeMode: !waSafety.safeMode })}
                        title="Safe Mode removes external links from 1st WhatsApp messages and varies wording per lead to avoid restrictions"
                        className="inline-flex items-center gap-1 font-semibold hover:opacity-80 transition-opacity"
                        style={{ color: waSafety.safeMode ? 'var(--q-ok)' : 'var(--q-warn)' }}
                      >
                        {waSafety.safeMode ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        <span>Safe Mode: {waSafety.safeMode ? 'ON' : 'OFF'}</span>
                      </button>

                      {waSafety.safeMode && touchStep === 'initial' && (
                        <>
                          <span style={{ color: 'var(--q-muted)' }}>· No link in 1st msg</span>
                          <button
                            type="button"
                            onClick={handleShuffleWording}
                            title="Generate a different natural phrasing for this lead"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors"
                            style={{
                              backgroundColor: 'var(--q-card)',
                              color: 'var(--q-ink)',
                              border: '1px solid var(--q-border)'
                            }}
                          >
                            <Shuffle className="w-2.5 h-2.5" />
                            <span>Shuffle wording</span>
                          </button>
                        </>
                      )}

                      {hasUrlInFirstMsg && (
                        <span className="font-medium" style={{ color: 'var(--q-warn)' }}>
                          · Link in 1st msg raises spam risk on new numbers
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={waSafety.tier}
                        onChange={(e) => updateWaSafety({ tier: e.target.value as WarmupTier })}
                        aria-label="WhatsApp account warmup level"
                        className="h-6 px-2 rounded-[6px] text-[10px] font-medium outline-none cursor-pointer"
                        style={{
                          backgroundColor: 'var(--q-card)',
                          color: 'var(--q-ink)',
                          border: '1px solid var(--q-border)'
                        }}
                      >
                        {(Object.values(WARMUP_TIERS) as Array<typeof WARMUP_TIERS[WarmupTier]>).map(t => (
                          <option key={t.id} value={t.id}>
                            {t.shortLabel}
                          </option>
                        ))}
                      </select>

                      <span
                        className="px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold"
                        style={
                          capReached
                            ? { backgroundColor: 'var(--q-danger-soft)', color: 'var(--q-danger)', border: '1px solid var(--q-danger-border)' }
                            : cooldownSec > 0
                              ? { backgroundColor: 'var(--q-warn-soft)', color: 'var(--q-warn)', border: '1px solid var(--q-warn-border)' }
                              : { backgroundColor: 'var(--q-card)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }
                        }
                      >
                        {waSafety.count}/{tierCfg.dailyCap} today
                        {capReached
                          ? ' · Cap reached'
                          : cooldownSec > 0
                            ? ` · Wait ${formatCooldown(cooldownSec)}`
                            : ' · Ready'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Follow-Up Step + Message Style Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: 'initial', label: '1st Message' },
                    ...(channel === 'whatsapp' ? [{ id: 'send_link', label: 'Send Link (Replied)' }] : []),
                    { id: 'followup', label: '2nd Follow-Up' },
                    { id: 'followup_3', label: '3rd Follow-Up' },
                    {
                      id: 'opened',
                      label: (Number(activeLead.preview_opens) || 0) > 0
                        ? `Opened (${activeLead.preview_opens}x)`
                        : 'Opened Link'
                    }
                  ].map(step => (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setTouchStep(step.id as any)}
                      className={`h-6 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                        touchStep === step.id ? 'q-cta' : 'q-btn'
                      }`}
                    >
                      {step.label}
                    </button>
                  ))}
                </div>

                {touchStep === 'initial' && (
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { id: 'elevator', label: 'Elevator Pitch' },
                      { id: 'template', label: 'Template' },
                      { id: 'short', label: 'Short' },
                      { id: 'problem', label: 'Problem-First' },
                      { id: 'friendly', label: 'Friendly' }
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTone(t.id as any)}
                        className="h-6 px-2 rounded-[6px] text-[10px] font-medium transition-colors"
                        style={{
                          backgroundColor: tone === t.id ? 'var(--q-accent-soft)' : 'transparent',
                          color: tone === t.id ? 'var(--q-accent)' : 'var(--q-muted)',
                          border: `1px solid ${tone === t.id ? 'var(--q-accent-border)' : 'var(--q-border)'}`
                        }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {channel === 'email' && (
                <div>
                  <label className="block text-[10px] font-medium mb-1 uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                    Subject
                  </label>
                  <input
                    type="text"
                    value={draftSubject}
                    onChange={(e) => setDraftSubject(e.target.value)}
                    placeholder={`Quick website preview for ${activeLead.business_name}`}
                    className="q-input w-full h-8 px-3 rounded-[8px] text-xs font-medium outline-none"
                  />
                </div>
              )}

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={channel === 'email' ? 8 : 9}
                className="q-input w-full p-3 rounded-[8px] text-[13px] leading-relaxed outline-none resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                    <kbd className="text-[10px] font-mono px-1 rounded" style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}>C</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDraft}
                    title="Restore default template message"
                    className="q-btn h-8 px-2.5 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <span>Skip</span>
                    <kbd className="text-[10px] font-mono px-1 rounded" style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}>S</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFlag(quickFlagForChannel.id)}
                    title={
                      hasFlag(activeLead.tags, quickFlagForChannel.id)
                        ? `Remove "${quickFlagForChannel.label}" flag`
                        : `Mark lead as "${quickFlagForChannel.label}" and move to next`
                    }
                    className="q-btn h-8 px-2.5 rounded-[8px] text-xs font-medium flex items-center gap-1.5 transition-colors"
                    style={
                      hasFlag(activeLead.tags, quickFlagForChannel.id)
                        ? getDispositionStyle(quickFlagForChannel.id === 'email_bounced' ? 'danger' : 'warn')
                        : undefined
                    }
                  >
                    {hasFlag(activeLead.tags, quickFlagForChannel.id) ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Flag className="w-3.5 h-3.5" />
                    )}
                    <span>{quickFlagForChannel.label}</span>
                  </button>
                  <div className="relative" ref={flagMenuRef}>
                    <button
                      type="button"
                      onClick={() => setFlagMenuOpen(o => !o)}
                      title="Mark lead disposition / channel status"
                      className="q-btn h-8 px-2.5 rounded-[8px] text-xs font-medium flex items-center gap-1"
                    >
                      <span>More flags</span>
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {flagMenuOpen && (
                      <div
                        className="absolute left-0 bottom-full mb-1.5 w-52 rounded-xl shadow-lg p-1.5 z-30 space-y-0.5"
                        style={{
                          backgroundColor: 'var(--q-card)',
                          border: '1px solid var(--q-border-strong)'
                        }}
                      >
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                          Outreach flags
                        </div>
                        {DISPOSITIONS.map(opt => {
                          const active = hasFlag(activeLead.tags, opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleToggleFlag(opt.id)}
                              className="w-full px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--q-hover)]"
                              style={{ color: 'var(--q-ink)' }}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      opt.tone === 'danger'
                                        ? 'var(--q-danger)'
                                        : opt.tone === 'warn'
                                          ? 'var(--q-warn)'
                                          : opt.tone === 'info'
                                            ? 'var(--q-info)'
                                            : 'var(--q-muted)'
                                  }}
                                />
                                <span className="truncate">{opt.label}</span>
                              </span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--q-ok)' }} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {channel !== 'email' && (
                    <label
                      className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none mr-1"
                      style={{ color: 'var(--q-muted)' }}
                      title="Automatically open WhatsApp/Social when clicking Approve & next"
                    >
                      <input
                        type="checkbox"
                        checked={autoOpenOnApprove}
                        onChange={(e) => setAutoOpenOnApprove(e.target.checked)}
                        className="rounded accent-emerald-600"
                      />
                      <span>Auto-open</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenChannel}
                    title={
                      channel === 'whatsapp' && companionReady
                        ? 'Single-tab mode active: reuses your already-open WhatsApp Web tab'
                        : undefined
                    }
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {channel === 'whatsapp'
                        ? (activeLead.phone ? 'Open WhatsApp' : 'No phone (Copy)')
                        : channel === 'email'
                          ? (activeLead.email ? 'Open Email' : 'No email (Copy)')
                          : `Copy & Open ${CHANNELS.find(c => c.id === channel)?.label.split(' ')[0]}`}
                    </span>
                    {channel === 'whatsapp' && companionReady && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--q-ok)' }}
                        aria-label="Single-tab WhatsApp reuse active"
                      />
                    )}
                  </button>
                  {channel === 'email' && smtpReady && (
                    <button
                      type="button"
                      disabled={isSendingSingle || !activeLead.email}
                      onClick={handleSendSingleEmail}
                      className="q-cta h-8 px-3.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isSendingSingle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                      <span>{isSendingSingle ? 'Sending...' : 'Send Email'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSendAndNext}
                    className={`${channel === 'email' && smtpReady ? 'q-btn' : 'q-cta'} h-8 px-3.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Approve &amp; next</span>
                    <kbd className="text-[10px] font-mono px-1 rounded bg-white/15">A</kbd>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              Select leads on 1. Discover to prepare personalized outreach.
            </div>
          )}
        </div>

        {/* Col 3: Live Website Preview Card */}
        <div className="q-card rounded-[10px] overflow-hidden">
          <div
            className="px-3 py-2 text-[11px] font-mono flex items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
          >
            <span className="truncate">
              {activeLead?.preview_url ? activeLead.preview_url.replace(/^https?:\/\//, '') : 'preview.not-synced-yet'}
            </span>
            {activeLead?.preview_url && (
              <a
                href={activeLead.preview_url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 hover:underline"
                style={{ color: 'var(--q-accent)' }}
              >
                Open
              </a>
            )}
          </div>

          {activeLead ? (
            <>
              <div
                className="p-5 space-y-3"
                style={{
                  background: 'linear-gradient(180deg, #18181b 0%, #27272a 100%)',
                  color: '#ffffff',
                }}
              >
                <div className="text-[10px] font-mono uppercase tracking-widest" style={{ color: '#34d399' }}>
                  {activeLead.category} Template Preview
                </div>
                <div className="text-base font-bold leading-snug" style={{ color: '#ffffff' }}>
                  {activeLead.business_name}
                </div>
                <div className="text-xs" style={{ color: '#d4d4d8' }}>
                  {activeLead.rating}★ Rated · {activeLead.reviews_count} Google Reviews · {activeLead.city || 'Local'}
                </div>
                <div
                  className="p-2.5 rounded-lg text-xs font-mono"
                  style={{ backgroundColor: 'rgba(255, 255, 255, 0.12)', color: '#f4f4f5' }}
                >
                  {activeLead.phone || 'Phone imported from Google Maps'}
                </div>
                <div
                  className="inline-block px-3 py-1.5 rounded-md text-xs font-semibold"
                  style={{ backgroundColor: '#34d399', color: '#09090b' }}
                >
                  Book Appointment
                </div>
              </div>
              <div className="p-3.5 text-[11px] space-y-2" style={{ color: 'var(--q-muted)' }}>
                <p>
                  This business receives its own unique 14-day preview link populated live from Notion.
                </p>
                {activeLead.preview_url ? (
                  <a
                    href={activeLead.preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="q-btn w-full h-8 rounded-[7px] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Live Preview</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={handleSyncActiveLead}
                    className="q-cta w-full h-8 rounded-[7px] text-xs font-semibold disabled:opacity-50"
                  >
                    {isSyncing ? 'Generating...' : 'Generate Unique Link'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              Preview appears here once a lead is selected.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
