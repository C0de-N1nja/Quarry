// WhatsApp Anti-Ban Safe Mode engine:
// 1. No-link cold openers (ask permission first, drop preview URL after they reply)
// 2. Deterministic per-lead wording variation (spintax) so messages never look copy-pasted
// 3. Daily warmup send caps + cooldown pacing tracker in localStorage

export type WarmupTier = 'new' | 'warming' | 'mature';

export interface WarmupTierConfig {
  id: WarmupTier;
  label: string;
  shortLabel: string;
  dailyCap: number;
  cooldownSeconds: number;
}

export const WARMUP_TIERS: Record<WarmupTier, WarmupTierConfig> = {
  new: {
    id: 'new',
    label: 'New Account (Days 1-3)',
    shortLabel: 'New (8/day)',
    dailyCap: 8,
    cooldownSeconds: 180
  },
  warming: {
    id: 'warming',
    label: 'Warming (Days 4-7)',
    shortLabel: 'Warming (20/day)',
    dailyCap: 20,
    cooldownSeconds: 120
  },
  mature: {
    id: 'mature',
    label: 'Mature (Week 2+)',
    shortLabel: 'Mature (40/day)',
    dailyCap: 40,
    cooldownSeconds: 60
  }
};

export interface WhatsAppSafetyState {
  date: string;
  count: number;
  lastSentAt: number | null;
  lastLeadId: string | null;
  tier: WarmupTier;
  safeMode: boolean;
}

const STORAGE_KEY = 'quarry_wa_safety_v1';

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadWhatsAppSafetyState(): WhatsAppSafetyState {
  const today = todayKey();
  const defaults: WhatsAppSafetyState = {
    date: today,
    count: 0,
    lastSentAt: null,
    lastLeadId: null,
    tier: 'new',
    safeMode: true
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const tier: WarmupTier =
      parsed?.tier === 'warming' || parsed?.tier === 'mature' ? parsed.tier : 'new';
    const safeMode = typeof parsed?.safeMode === 'boolean' ? parsed.safeMode : true;
    if (parsed?.date !== today) {
      return { ...defaults, tier, safeMode };
    }
    return {
      date: today,
      count: Math.max(0, Number(parsed?.count) || 0),
      lastSentAt: typeof parsed?.lastSentAt === 'number' ? parsed.lastSentAt : null,
      lastLeadId: parsed?.lastLeadId ? String(parsed.lastLeadId) : null,
      tier,
      safeMode
    };
  } catch {
    return defaults;
  }
}

export function saveWhatsAppSafetyState(state: WhatsAppSafetyState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function recordWhatsAppColdSend(
  prev: WhatsAppSafetyState,
  leadId: string | number
): WhatsAppSafetyState {
  const today = todayKey();
  const baseCount = prev.date === today ? prev.count : 0;
  const now = Date.now();
  const idStr = String(leadId);

  // Deduplicate if the user clicks "Open WhatsApp" then "Approve & next" on the same lead
  const isDuplicateSameLead =
    prev.date === today &&
    prev.lastLeadId === idStr &&
    prev.lastSentAt !== null &&
    now - prev.lastSentAt < 90_000;

  const next: WhatsAppSafetyState = {
    ...prev,
    date: today,
    count: isDuplicateSameLead ? baseCount : baseCount + 1,
    lastSentAt: now,
    lastLeadId: idStr
  };
  saveWhatsAppSafetyState(next);
  return next;
}

export function getCooldownRemainingSeconds(
  state: WhatsAppSafetyState,
  nowMs: number = Date.now()
): number {
  if (!state.lastSentAt || state.date !== todayKey()) return 0;
  const tier = WARMUP_TIERS[state.tier] || WARMUP_TIERS.new;
  const elapsed = Math.floor((nowMs - state.lastSentAt) / 1000);
  return Math.max(0, tier.cooldownSeconds - elapsed);
}

export function formatCooldown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pick<T>(arr: T[], seed: number, offset: number): T {
  return arr[(seed + offset) % arr.length];
}

export interface SafeDraftInput {
  leadId: string | number;
  name: string;
  city: string;
  rating: string | number;
  reviewsCount: string | number;
  noWeb: boolean;
  gapSummary: string;
  previewLink: string;
  tone: 'elevator' | 'template' | 'short' | 'problem' | 'friendly';
  variationOffset?: number;
}

/**
 * Generates a natural, per-lead varied WhatsApp opener with ZERO external URL.
 * Asking permission before sharing a link dramatically reduces WhatsApp spam flags
 * on new/warming Business accounts and increases reply rates.
 */
export function buildSafeWhatsAppOpener(input: SafeDraftInput): string {
  const seed = hashSeed(`${input.leadId}:${input.name}`) + (input.variationOffset || 0) * 7;
  const greeting = pick(['Hi', 'Hello', 'Hey', 'Hi there'], seed, 0);
  const askPermission = pick(
    [
      'Mind if I send over the link?',
      'Would you like me to share the link here?',
      'Okay if I drop the link for you to take a quick look?',
      'Can I send the preview link over?'
    ],
    seed,
    3
  );

  const hasRating = Number(input.rating) >= 4.0;
  const ratingPhrase = hasRating ? `${Number(input.rating).toFixed(1)}★ listing in ${input.city}` : `business in ${input.city}`;

  if (input.tone === 'short') {
    if (input.noWeb) {
      const variants = [
        `${greeting} ${input.name}, I saw your ${ratingPhrase} doesn't have a website yet, so I put together a quick sample site for you. ${askPermission}`,
        `${greeting} ${input.name}, quick question: I noticed there's no website linked for ${input.name} in ${input.city} and made a simple sample page for you. ${askPermission}`,
        `${greeting} ${input.name}, I came across your ${ratingPhrase} and put together a quick sample website for you. ${askPermission}`
      ];
      return pick(variants, seed, 1);
    }
    const variants = [
      `${greeting} ${input.name}, I looked at your website in ${input.city} and put together a cleaner sample version for you. ${askPermission}`,
      `${greeting} ${input.name}, I came across your ${ratingPhrase} and made a simpler version of your website that's easier to use on a phone. ${askPermission}`,
      `${greeting} ${input.name}, I put together a fresh sample website for ${input.name}. ${askPermission}`
    ];
    return pick(variants, seed, 1);
  }

  if (input.tone === 'friendly') {
    if (input.noWeb) {
      const variants = [
        `${greeting} ${input.name}! I came across your ${ratingPhrase} and noticed there's no website linked yet, so I put together a quick sample site using your details. ${askPermission}`,
        `${greeting} ${input.name}, hope your week is going well. I came across your business in ${input.city} and noticed there's no website yet, so I put together a simple sample page for you. ${askPermission}`
      ];
      return pick(variants, seed, 2);
    }
    const variants = [
      `${greeting} ${input.name}! I came across your ${ratingPhrase} and noticed ${input.gapSummary}, so I put together a cleaner sample site for you. ${askPermission}`,
      `${greeting} ${input.name}, hope your week is going well. I checked your website in ${input.city} and put together a simpler sample version for ${input.name}. ${askPermission}`
    ];
    return pick(variants, seed, 2);
  }

  // Default: Elevator Pitch / Problem-First / Template (link-free, plain business English)
  if (input.noWeb) {
    const variants = [
      `${greeting} ${input.name}, I came across your ${ratingPhrase} and noticed there's no website linked yet, so I put together a quick sample site for you. ${askPermission}`,
      `${greeting} ${input.name}, I saw ${input.name} in ${input.city} doesn't have a website yet, so I put together a simple sample page you can look at on your phone. ${askPermission}`,
      `${greeting} ${input.name}, I was looking at local businesses in ${cityOrFallback(input.city)} and noticed ${input.name} doesn't have a website yet. I made a quick sample site for you. ${askPermission}`
    ];
    return pick(variants, seed, 1);
  }

  const webVariants = [
    `${greeting} ${input.name}, I looked at your website in ${input.city} and noticed ${input.gapSummary}. I put together a cleaner sample version for ${input.name}. ${askPermission}`,
    hasRating
      ? `${greeting} ${input.name}, your ${ratingPhrase} stands out, though on your website ${input.gapSummary}. I made a simpler sample site for you. ${askPermission}`
      : `${greeting} ${input.name}, I came across your business in ${input.city} and noticed ${input.gapSummary}. I made a simpler sample site for you. ${askPermission}`,
    `${greeting} ${input.name}, I noticed ${input.gapSummary} on ${input.name}'s website in ${input.city}, so I put together a cleaner sample version using your details. ${askPermission}`
  ];
  return pick(webVariants, seed, 1);
}

/**
 * Step 2 message once the prospect replies ("Yes" / "Sure") to safely deliver the sample link.
 */
export function buildSafeWhatsAppLinkReply(input: SafeDraftInput): string {
  const seed = hashSeed(`${input.leadId}:reply:${input.name}`) + (input.variationOffset || 0) * 5;
  const variants = [
    `Here's the sample website I put together for ${input.name}:\n${input.previewLink}\n\nTake a look on your phone whenever you have a minute and let me know what you think.`,
    `Here you go, this is the sample site I made for ${input.name}:\n${input.previewLink}\n\nI can update the text, photos, or contact buttons if you want.`,
    `Thanks! Here's the sample link for ${input.name}:\n${input.previewLink}\n\nLet me know if you want me to change anything or put it live for you.`
  ];
  return pick(variants, seed, 0);
}

function cityOrFallback(city: string): string {
  return city && city.trim() ? city.trim() : 'local';
}
