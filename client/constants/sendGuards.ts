import type { BusinessItem } from '@/types/quarry';
import { hasFlag } from './dispositions';
import { getTouchCount, isFollowUpDue } from './crmStatus';

export type SendChannel = 'whatsapp' | 'email' | 'instagram' | 'facebook' | 'linkedin';

export function getPrimaryChannel(b: Partial<BusinessItem>): SendChannel {
  const ch = String(b.last_contact_channel || '').toLowerCase();
  if (ch === 'whatsapp' || ch === 'email' || ch === 'instagram' || ch === 'facebook' || ch === 'linkedin') {
    return ch;
  }
  return b.phone ? 'whatsapp' : (b.email ? 'email' : 'whatsapp');
}

// Strict weak-site check: ignores noisy non-bug signals (agency credit, live chat, JS booking widgets)
export function isWeakWebsite(b?: Partial<BusinessItem> | null): boolean {
  if (!b) return false;
  const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
  if (hasNoWeb) return false;
  const hasScore = b.audit_overall_score !== null && b.audit_overall_score !== undefined;
  const coreFailures = [
    b.sig_no_ssl,
    b.sig_not_mobile,
    b.sig_outdated,
    b.sig_ad_leaking,
    b.sig_diy_builder,
    b.sig_no_form
  ].filter(v => v === 'problem').length;
  if (hasScore && Number(b.audit_overall_score) < 70) return true;
  return coreFailures >= 2;
}

export const BLOCKED_EMAIL_LOCAL_PARTS = new Set([
  'example', 'test', 'testing', 'yourname', 'your-email', 'youremail', 'email',
  'name', 'user', 'username', 'sample', 'demo', 'placeholder', 'someone',
  'noreply', 'no-reply', 'no_reply', 'donotreply', 'do-not-reply', 'do_not_reply',
  'mailer-daemon', 'postmaster', 'hostmaster', 'bounce', 'bounces', 'abuse', 'spam'
]);

export const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'domain.com', 'yourdomain.com',
  'email.com', 'test.com', 'mysite.com', 'company.com', 'website.com',
  'localhost', 'wixpress.com', 'sentry.io', 'sentry-next.wixpress.com',
  'wordpress.org', 'w3.org', 'schema.org', 'gravatar.com', 'cloudflare.com',
  'google.com', 'facebook.com', 'instagram.com', 'twitter.com', 'linkedin.com',
  'latofonts.com', 'fonts.google.com', 'fontawesome.com', 'typekit.net', 'myfonts.com',
  'fonts.com', 'themeforest.net', 'envato.com', 'elementor.com', 'yoast.com',
  'flaticon.com', 'freepik.com', 'shutterstock.com', 'unsplash.com', 'pexels.com'
]);

export function cleanEmailAddress(raw?: string | null): string {
  let e = String(raw || '').trim().replace(/^mailto:/i, '');
  try {
    if (/%[0-9a-f]{2}/i.test(e)) e = decodeURIComponent(e);
  } catch {
    e = e.replace(/%20/gi, ' ');
  }
  return e.trim().replace(/^[\s"'<]+|[\s"'>.,;]+$/g, '');
}

export function getEmailDefectReason(raw?: string | null): string | null {
  const email = cleanEmailAddress(raw).toLowerCase();
  if (!email) return 'Missing email';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return 'Malformed email';
  if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?|ttf|map)$/i.test(email)) return 'Asset file, not an email';
  const [local, domain] = email.split('@');
  if (!local || !domain) return 'Malformed email';
  if (BLOCKED_EMAIL_LOCAL_PARTS.has(local)) return 'Placeholder / fake email';
  if (
    BLOCKED_EMAIL_DOMAINS.has(domain) ||
    domain.endsWith('.wixpress.com') ||
    domain.endsWith('.sentry.io') ||
    domain.endsWith('.example.com')
  ) {
    return 'Placeholder / fake email';
  }
  return null;
}

export function hasValidPreviewUrl(b?: Partial<BusinessItem> | null): boolean {
  const url = String(b?.preview_url || '').trim();
  if (!/^https?:\/\//i.test(url) || /\s/.test(url)) return false;
  if (/your-preview-site\.vercel\.app/i.test(url)) return false;
  if (/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) return false;
  if (/\/(undefined|null)(\/|\?|$)/i.test(url)) return false;
  return true;
}

export function getLeadBlockReason(
  b: Partial<BusinessItem> | null | undefined,
  channel: SendChannel,
  opts?: { allowReplied?: boolean }
): string | null {
  if (!b) return 'Lead not selected';
  if (b.opted_out || hasFlag(b.tags, 'do_not_contact')) return 'Lead is marked Do Not Contact';
  if (hasFlag(b.tags, 'not_interested')) return 'Lead is marked Not Interested';

  const status = String(b.status || '').toLowerCase().trim();
  if (status === 'won' || status === 'closed' || status === 'client') return 'Lead is already a Won Client';
  if (status === 'lost' || status === 'archived') return 'Lead is marked Lost / Archived';
  if (!opts?.allowReplied && (status === 'replied' || status === 'negotiating')) {
    return 'Lead already replied (use the Replies tab)';
  }

  if (channel === 'email' && hasFlag(b.tags, 'email_bounced')) return 'Email previously bounced';
  if (channel === 'whatsapp' && (hasFlag(b.tags, 'not_on_whatsapp') || hasFlag(b.tags, 'wrong_number'))) {
    return hasFlag(b.tags, 'wrong_number') ? 'Wrong phone number' : 'Not on WhatsApp';
  }
  if ((channel === 'instagram' || channel === 'facebook' || channel === 'linkedin') && hasFlag(b.tags, 'dm_closed')) {
    return 'DMs are closed on this profile';
  }
  return null;
}

export function isActionableDueFollowUp(b?: Partial<BusinessItem> | null): boolean {
  if (!b || !isFollowUpDue(b)) return false;
  return !getLeadBlockReason(b, getPrimaryChannel(b));
}

export function isWithinSendCooldown(b?: Partial<BusinessItem> | null, hours = 20): boolean {
  const raw = String((b as any)?.last_sequence_sent_at || '').trim();
  if (!raw) return false;
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const ts = Date.parse(iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < hours * 3_600_000;
}

export function getFollowUpTemplateKind(b?: Partial<BusinessItem> | null): 'opened' | 'followup_2' | 'followup_3' {
  if ((Number(b?.preview_opens) || 0) > 0) return 'opened';
  return getTouchCount(b) >= 2 ? 'followup_3' : 'followup_2';
}

export function validateMessageDraft(params: {
  subject?: string;
  body: string;
  channel: SendChannel;
  requirePreviewLink: boolean;
  previewUrl?: string | null;
}): string | null {
  const subject = String(params.subject || '').trim();
  const body = String(params.body || '').trim();
  if (params.channel === 'email' && !subject) return 'Email subject is empty';
  if (!body) return 'Message body is empty';
  if (/\{\{[^}]+\}\}/.test(`${subject} ${body}`)) return 'Unreplaced template placeholder ({{...}}) found';
  if (/\[Click Generate Unique Link/i.test(body)) return 'Generate a unique preview link first before sending';
  if (/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(body)) return 'Localhost URL detected in message';
  if (/\bYour Name\b/.test(body)) return 'Default "Your Name" signature found (set SENDER_NAME in .env)';
  if (params.requirePreviewLink) {
    if (/your-preview-site\.vercel\.app/i.test(body)) return 'Placeholder preview URL detected in message';
    if (!hasValidPreviewUrl({ preview_url: params.previewUrl ?? undefined })) return 'Missing valid unique preview link';
  }
  return null;
}
