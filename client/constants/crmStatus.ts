import type { CSSProperties } from 'react';
import type { BusinessItem } from '@/types/quarry';

export type CrmStage = 'new' | 'messaged' | 'replied' | 'won' | 'lost';

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeLeadStatus(status?: string | null): CrmStage {
  const s = String(status || 'new').toLowerCase().trim();
  if (s === 'won' || s === 'closed' || s === 'client') return 'won';
  if (s === 'replied' || s === 'negotiating') return 'replied';
  if (s === 'lost' || s === 'archived') return 'lost';
  if (s === 'messaged' || s === 'contacted' || s === 'follow_up') return 'messaged';
  return 'new';
}

export function isActiveDealStatus(status?: string | null): boolean {
  const s = normalizeLeadStatus(status);
  return s === 'messaged' || s === 'replied' || s === 'won';
}

export function isClientLead(b?: Partial<BusinessItem> | null): boolean {
  return normalizeLeadStatus(b?.status) === 'won';
}

export function isRepliedLead(b?: Partial<BusinessItem> | null): boolean {
  return normalizeLeadStatus(b?.status) === 'replied';
}

export function isLostLead(b?: Partial<BusinessItem> | null): boolean {
  return normalizeLeadStatus(b?.status) === 'lost' || Boolean(b?.opted_out);
}

/**
 * Returns exact touch count sent (0 = not sent yet, 1 = Msg 1, 2 = Msg 2, 3+ = Msg 3+).
 * Handles legacy SQLite rows where sequence_step defaulted to 1 while status was still 'new'.
 */
export function getTouchCount(b?: Partial<BusinessItem> | null): number {
  if (!b) return 0;
  const stage = normalizeLeadStatus(b.status);
  if (stage === 'new' && !b.contacted_at) return 0;
  const step = Number(b.sequence_step);
  if (Number.isFinite(step) && step > 0) return step;
  if (stage === 'messaged' || stage === 'replied' || stage === 'won' || Boolean(b.contacted_at)) {
    return 1;
  }
  return 0;
}

export function isFollowUpDue(b?: Partial<BusinessItem> | null): boolean {
  if (!b) return false;
  const stage = normalizeLeadStatus(b.status);
  if (stage !== 'messaged' || b.opted_out) return false;
  if (!b.follow_up_at) return false;
  const datePart = String(b.follow_up_at).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return false;
  return datePart <= todayIsoDate();
}

export function getFollowUpInfo(b?: Partial<BusinessItem> | null): { text: string; isDue: boolean } | null {
  if (!b) return null;
  const stage = normalizeLeadStatus(b.status);
  if (stage !== 'messaged' || b.opted_out || !b.follow_up_at) return null;

  const datePart = String(b.follow_up_at).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

  const today = todayIsoDate();
  if (datePart === today) {
    return { text: 'Due today', isDue: true };
  }

  const targetMs = Date.parse(`${datePart}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;

  const diffDays = Math.round((targetMs - todayMs) / 86_400_000);
  if (diffDays < 0) {
    return { text: `Overdue ${Math.abs(diffDays)}d`, isDue: true };
  }
  if (diffDays === 1) {
    return { text: 'Due tomorrow', isDue: false };
  }
  const formatted = new Date(targetMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
  return { text: `Due ${formatted}`, isDue: false };
}

export type FollowUpBucket = 'overdue' | 'today' | 'd1' | 'd2' | 'd3' | 'd4plus' | 'none';

export interface FollowUpCountdown {
  date: string;
  daysRemaining: number;
  label: string;
  shortDate: string;
  bucket: FollowUpBucket;
  isDue: boolean;
}

export function addDaysIsoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getFollowUpCountdown(b?: Partial<BusinessItem> | null): FollowUpCountdown | null {
  if (!b) return null;
  const stage = normalizeLeadStatus(b.status);
  if (stage !== 'messaged' || b.opted_out || !b.follow_up_at) return null;

  const datePart = String(b.follow_up_at).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

  const today = todayIsoDate();
  const targetMs = Date.parse(`${datePart}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;

  const daysRemaining = Math.round((targetMs - todayMs) / 86_400_000);
  const shortDate = new Date(targetMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });

  if (daysRemaining < 0) {
    return {
      date: datePart,
      daysRemaining,
      label: `Overdue ${Math.abs(daysRemaining)}d`,
      shortDate,
      bucket: 'overdue',
      isDue: true
    };
  }
  if (daysRemaining === 0) {
    return {
      date: datePart,
      daysRemaining: 0,
      label: 'Due today',
      shortDate,
      bucket: 'today',
      isDue: true
    };
  }
  const label = daysRemaining === 1 ? '1 day left' : `${daysRemaining} days left`;
  const bucket: FollowUpBucket =
    daysRemaining === 1 ? 'd1' : daysRemaining === 2 ? 'd2' : daysRemaining === 3 ? 'd3' : 'd4plus';
  return {
    date: datePart,
    daysRemaining,
    label,
    shortDate,
    bucket,
    isDue: false
  };
}

export function getStageBadge(b?: Partial<BusinessItem> | null): {
  label: string;
  stage: CrmStage;
  style: CSSProperties;
} {
  const stage = normalizeLeadStatus(b?.status);
  const touches = getTouchCount(b);

  if (stage === 'won') {
    return {
      label: b?.deal_value ? `Client ($${Number(b.deal_value).toLocaleString()})` : 'Client',
      stage,
      style: {
        backgroundColor: 'var(--q-ok-soft)',
        color: 'var(--q-ok)',
        border: '1px solid var(--q-ok-border)'
      }
    };
  }
  if (stage === 'replied') {
    return {
      label: 'Replied',
      stage,
      style: {
        backgroundColor: 'var(--q-info-soft)',
        color: 'var(--q-info)',
        border: '1px solid var(--q-info-border)'
      }
    };
  }
  if (stage === 'lost') {
    return {
      label: 'Lost',
      stage,
      style: {
        backgroundColor: 'var(--q-danger-soft)',
        color: 'var(--q-danger)',
        border: '1px solid var(--q-danger-border)'
      }
    };
  }
  if (stage === 'messaged') {
    const touchLabel = touches >= 3 ? 'Msg 3 (Done)' : `Msg ${Math.max(1, touches)} Sent`;
    return {
      label: touchLabel,
      stage,
      style: {
        backgroundColor: 'var(--q-accent-soft)',
        color: 'var(--q-accent)',
        border: '1px solid var(--q-accent-border)'
      }
    };
  }
  return {
    label: 'New',
    stage: 'new',
    style: {
      backgroundColor: 'var(--q-muted-bg)',
      color: 'var(--q-muted)',
      border: '1px solid var(--q-border)'
    }
  };
}
