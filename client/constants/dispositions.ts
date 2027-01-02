export type DispositionId =
  | 'not_on_whatsapp'
  | 'wrong_number'
  | 'email_bounced'
  | 'dm_closed'
  | 'try_later'
  | 'not_interested'
  | 'do_not_contact'
  | 'off_niche';

export interface DispositionOption {
  id: DispositionId;
  label: string;
  shortLabel: string;
  tone: 'warn' | 'danger' | 'info' | 'muted';
  isTerminal?: boolean;
  affectsChannel?: 'whatsapp' | 'email' | 'social' | 'all';
}

export const DISPOSITIONS: DispositionOption[] = [
  {
    id: 'not_on_whatsapp',
    label: 'Not on WhatsApp',
    shortLabel: 'Not on WA',
    tone: 'warn',
    affectsChannel: 'whatsapp',
  },
  {
    id: 'wrong_number',
    label: 'Wrong / Dead Number',
    shortLabel: 'Wrong #',
    tone: 'danger',
    affectsChannel: 'whatsapp',
  },
  {
    id: 'email_bounced',
    label: 'Email Bounced',
    shortLabel: 'Bounced',
    tone: 'danger',
    affectsChannel: 'email',
  },
  {
    id: 'dm_closed',
    label: 'DMs Closed',
    shortLabel: 'DMs Closed',
    tone: 'warn',
    affectsChannel: 'social',
  },
  {
    id: 'try_later',
    label: 'Try Later / Follow Up',
    shortLabel: 'Try Later',
    tone: 'info',
  },
  {
    id: 'not_interested',
    label: 'Not Interested',
    shortLabel: 'Not Interested',
    tone: 'muted',
    isTerminal: true,
    affectsChannel: 'all',
  },
  {
    id: 'do_not_contact',
    label: 'Do Not Contact',
    shortLabel: 'DNC',
    tone: 'danger',
    isTerminal: true,
    affectsChannel: 'all',
  },
  {
    id: 'off_niche',
    label: 'Off-Niche',
    shortLabel: 'Off-Niche',
    tone: 'muted',
    isTerminal: true,
    affectsChannel: 'all',
  },
];

export const DISPOSITION_MAP: Record<string, DispositionOption> = Object.fromEntries(
  DISPOSITIONS.map((d) => [d.id, d])
);

export function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((t) => String(t || '').trim()).filter(Boolean)));
  }
  if (typeof raw === 'string' && raw.trim()) {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

export function getLeadDispositions(tags?: string[] | string | null): DispositionOption[] {
  const list = parseTags(tags);
  return list
    .map((id) => DISPOSITION_MAP[id])
    .filter((d): d is DispositionOption => Boolean(d));
}

export function hasFlag(tags: string[] | string | null | undefined, flagId: DispositionId): boolean {
  return parseTags(tags).includes(flagId);
}

export function getDispositionStyle(tone: DispositionOption['tone']) {
  if (tone === 'danger') {
    return {
      backgroundColor: 'var(--q-danger-soft)',
      color: 'var(--q-danger)',
      border: '1px solid var(--q-danger-border)',
    };
  }
  if (tone === 'warn') {
    return {
      backgroundColor: 'var(--q-warn-soft)',
      color: 'var(--q-warn)',
      border: '1px solid var(--q-warn-border)',
    };
  }
  if (tone === 'info') {
    return {
      backgroundColor: 'var(--q-info-soft)',
      color: 'var(--q-info)',
      border: '1px solid var(--q-info-border)',
    };
  }
  return {
    backgroundColor: 'var(--q-muted-bg)',
    color: 'var(--q-muted)',
    border: '1px solid var(--q-border)',
  };
}
