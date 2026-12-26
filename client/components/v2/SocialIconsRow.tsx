'use client';

import React from 'react';
import { BusinessItem } from '@/types/quarry';

export interface SocialLinkItem {
  key: 'facebook' | 'instagram' | 'linkedin' | 'twitter' | 'tiktok' | 'youtube' | 'linktree';
  label: string;
  short: string;
  url: string;
  color: string;
  bg: string;
}

function normalizeUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
}

export function extractSocialLinks(b: Partial<BusinessItem>): SocialLinkItem[] {
  const sp = (b.social_profiles && typeof b.social_profiles === 'object' ? b.social_profiles : {}) as Record<string, any>;
  const items: SocialLinkItem[] = [];

  const fb = normalizeUrl(b.facebook_url || sp.facebook);
  if (fb) items.push({ key: 'facebook', label: 'Facebook', short: 'FB', url: fb, color: '#1877F2', bg: 'rgba(24, 119, 242, 0.12)' });

  const ig = normalizeUrl(b.instagram_url || sp.instagram);
  if (ig) items.push({ key: 'instagram', label: 'Instagram', short: 'IG', url: ig, color: '#E1306C', bg: 'rgba(225, 48, 108, 0.12)' });

  const li = normalizeUrl(sp.linkedin);
  if (li) items.push({ key: 'linkedin', label: 'LinkedIn', short: 'IN', url: li, color: '#0A66C2', bg: 'rgba(10, 102, 194, 0.12)' });

  const tw = normalizeUrl(sp.twitter);
  if (tw) items.push({ key: 'twitter', label: 'X / Twitter', short: 'X', url: tw, color: 'var(--q-ink)', bg: 'var(--q-muted-bg)' });

  const tt = normalizeUrl(sp.tiktok);
  if (tt) items.push({ key: 'tiktok', label: 'TikTok', short: 'TT', url: tt, color: 'var(--q-ink)', bg: 'var(--q-muted-bg)' });

  const yt = normalizeUrl(sp.youtube);
  if (yt) items.push({ key: 'youtube', label: 'YouTube', short: 'YT', url: yt, color: '#FF0000', bg: 'rgba(255, 0, 0, 0.10)' });

  const lt = normalizeUrl(sp.linktree);
  if (lt) items.push({ key: 'linktree', label: 'Linktree', short: 'LT', url: lt, color: '#16A34A', bg: 'rgba(22, 163, 74, 0.12)' });

  return items;
}

export function PlatformIcon({ platform }: { platform: SocialLinkItem['key'] | string }) {
  const key = String(platform || '').toLowerCase().replace(/^x\s*\/\s*/, '');
  switch (key) {
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className="w-3 h-3 fill-current" aria-hidden="true">
          <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.6-1.5h1.7V4.9c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H8v3h2.4v8h3.1z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className="w-3 h-3 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" className="w-3 h-3 fill-current" aria-hidden="true">
          <path d="M6.9 8.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM5.2 10h3.4v10H5.2V10zm5.5 0h3.2v1.4h.1c.4-.8 1.5-1.7 3.2-1.7 3.4 0 4 2.2 4 5.1V20h-3.4v-4.6c0-1.1 0-2.5-1.5-2.5s-1.8 1.2-1.8 2.4V20h-3.4V10z" />
        </svg>
      );
    case 'twitter':
      return (
        <svg viewBox="0 0 24 24" className="w-3 h-3 fill-current" aria-hidden="true">
          <path d="M18.2 3h2.9l-6.3 7.2L22 21h-5.8l-4.5-6-5.2 6H3.6l6.7-7.7L2.3 3h5.9l4.1 5.4L18.2 3zm-1 16.2h1.6L7.2 4.7H5.5l11.7 14.5z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className="w-3 h-3 fill-current" aria-hidden="true">
          <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3L10 15z" />
        </svg>
      );
    default:
      return <span className="text-[9px] font-bold leading-none">{platform.slice(0, 2).toUpperCase()}</span>;
  }
}

export function SocialIconsRow({
  business,
  showLabels = false,
}: {
  business: Partial<BusinessItem>;
  showLabels?: boolean;
}) {
  const links = extractSocialLinks(business);
  if (links.length === 0) {
    return (
      <span className="text-xs text-[var(--q-muted)]">
        None
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {links.map(link => (
        <a
          key={link.key}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          title={`${link.label}: ${link.url}`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold transition-opacity hover:opacity-80"
          style={{
            backgroundColor: link.bg,
            color: link.color,
          }}
        >
          <PlatformIcon platform={link.key} />
          {showLabels && <span>{link.label}</span>}
        </a>
      ))}
    </div>
  );
}
