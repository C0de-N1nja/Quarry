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

  const ratingBit = input.rating ? `${input.rating}★` : 'great';

  if (input.tone === 'short') {
    if (input.noWeb) {
      const variants = [
        `${greeting} ${input.name} team, noticed your ${ratingBit} Google listing in ${input.city} does not have a website linked yet, so I put together a quick demo site for you. ${askPermission}`,
        `${greeting} ${input.name} team, quick question: saw your ${input.city} profile has no website listed on Google Maps and mocked up a sample site for you. ${askPermission}`,
        `${greeting} ${input.name} team, came across your ${ratingBit} reviews in ${input.city} and built a quick website preview for ${input.name}. ${askPermission}`
      ];
      return pick(variants, seed, 1);
    }
    const variants = [
      `${greeting} ${input.name} team, checked out your website in ${input.city} and built a faster mobile preview version for ${input.name}. ${askPermission}`,
      `${greeting} ${input.name} team, saw your ${ratingBit} reviews in ${input.city} and put together a cleaner conversion-ready concept for your site. ${askPermission}`,
      `${greeting} ${input.name} team, mocked up an updated mobile version of ${input.name}'s site to help capture more local bookings. ${askPermission}`
    ];
    return pick(variants, seed, 1);
  }

  if (input.tone === 'friendly') {
    if (input.noWeb) {
      const variants = [
        `${greeting} ${input.name} team! Loved seeing your ${ratingBit} reviews in ${input.city}. I noticed there is no website on your Google profile yet, so I designed a quick sample preview using your details. ${askPermission}`,
        `${greeting} ${input.name} team, hope your week is going well! Came across your great reviews in ${input.city} and noticed no website is linked yet, so I mocked up a clean preview for ${input.name}. ${askPermission}`
      ];
      return pick(variants, seed, 2);
    }
    const variants = [
      `${greeting} ${input.name} team! Loved seeing your ${ratingBit} reviews in ${input.city}. I spotted a small mobile tweak (${input.gapSummary}) and mocked up a fresh concept for you. ${askPermission}`,
      `${greeting} ${input.name} team, hope your week is going well! Checked out your ${input.city} site and put together a faster preview concept for ${input.name}. ${askPermission}`
    ];
    return pick(variants, seed, 2);
  }

  // Default: Elevator Pitch / Problem-First / Template (outcome-driven, zero URL)
  if (input.noWeb) {
    const variants = [
      `${greeting} ${input.name} team, I noticed you have ${ratingBit} in ${input.city} with no official website linked on Google, which means high-intent local people searching online end up picking competitors every week. I already put together a working preview for ${input.name}. ${askPermission}`,
      `${greeting} ${input.name} team, quick note: your Google profile in ${input.city} has strong reviews (${ratingBit}), but without a website linked many local searchers click the next listing instead. I built a sample preview tailored to ${input.name}. ${askPermission}`,
      `${greeting} ${input.name} team, came across your ${cityOrFallback(input.city)} listing (${ratingBit} across ${input.reviewsCount || 'your'} Google reviews) and saw no website is connected yet, which usually costs bookings every month. I mocked up a quick demo site for you. ${askPermission}`,
      `${greeting} ${input.name} team, I was checking top-rated listings in ${input.city} and noticed ${input.name} does not have a website linked on Google Maps yet. I created a quick live preview to show how you could capture those searches. ${askPermission}`
    ];
    return pick(variants, seed, 1);
  }

  const webVariants = [
    `${greeting} ${input.name} team, I noticed your website in ${input.city} is likely losing ready-to-book visitors every month because ${input.gapSummary}. I put together a faster, conversion-ready preview for ${input.name}. ${askPermission}`,
    `${greeting} ${input.name} team, quick heads up: your ${ratingBit} listing in ${input.city} looks great, but on the site ${input.gapSummary}, which makes mobile visitors bounce to competitors. I mocked up an improved preview for you. ${askPermission}`,
    `${greeting} ${input.name} team, spotted a quick win on ${input.name}'s website in ${input.city} (${input.gapSummary}) that usually leaks local inquiries. I built a cleaner preview version using your details. ${askPermission}`
  ];
  return pick(webVariants, seed, 1);
}

/**
 * Step 2 message once the prospect replies ("Yes" / "Sure") to safely deliver the preview link.
 */
export function buildSafeWhatsAppLinkReply(input: SafeDraftInput): string {
  const seed = hashSeed(`${input.leadId}:reply:${input.name}`) + (input.variationOffset || 0) * 5;
  const variants = [
    `Awesome, here is the preview I built for ${input.name}:\n${input.previewLink}\n\nTake a quick look on your phone whenever you have 30 seconds and let me know what you think.`,
    `Here you go! This is the sample preview I put together for ${input.name}:\n${input.previewLink}\n\nHappy to adjust the text, photos, or booking button if you like the direction.`,
    `Thanks! Here is the working preview link for ${input.name}:\n${input.previewLink}\n\nLet me know if you would like me to connect it to your domain or customize anything.`
  ];
  return pick(variants, seed, 0);
}

function cityOrFallback(city: string): string {
  return city && city.trim() ? city.trim() : 'local';
}
