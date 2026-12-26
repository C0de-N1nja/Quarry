'use client';

import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';

export type TourScreenId =
  | 'today'
  | 'campaigns'
  | 'discover'
  | 'prospects'
  | 'research'
  | 'outreach'
  | 'pipeline'
  | 'activity'
  | 'templates'
  | 'settings';

export const TOUR_SEEN_STORAGE_KEY = 'quarry_tour_seen_v1';

const STEP_BANK: Record<TourScreenId, DriveStep[]> = {
  today: [
    {
      element: '[data-tour="campaign-switcher"]',
      popover: {
        title: 'Switch or Deactivate Campaigns Anytime',
        description:
          'Click here to jump between cities and niches, deactivate the active campaign to view all leads, or create a new campaign.',
        side: 'right',
        align: 'start'
      }
    },
    {
      element: '[data-tour="today-missions"]',
      popover: {
        title: 'Your 3 Daily Missions',
        description:
          'Start every day right here. Reply to real humans first, send today\'s due follow-ups second, then send your daily outreach batch.',
        side: 'bottom',
        align: 'center'
      }
    },
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: '4 Simple Steps in the Sidebar',
        description:
          'Everything in Quarry follows one straight line: Today (mission) -> 1. Leads (find & audit) -> 2. Outreach (send) -> 3. Results (deals & stats).',
        side: 'right',
        align: 'start'
      }
    },
    {
      element: '[data-tour="live-status"]',
      popover: {
        title: 'Real-Time Live Sync & Extension',
        description:
          'Green Live means Quarry updates instantly without refreshing. Ext v2.0.0 connects your WhatsApp Web chats two-way.',
        side: 'bottom',
        align: 'end'
      }
    },
    {
      element: '[data-tour="guide-btn"]',
      popover: {
        title: 'Need Help on Any Screen?',
        description:
          'Click Guide me on any page in Quarry to get a quick 15-second spotlight tour of that exact screen.',
        side: 'bottom',
        align: 'end'
      }
    }
  ],
  discover: [
    {
      element: '[data-tour="leads-subtabs"]',
      popover: {
        title: 'The 3-Step Leads Funnel',
        description:
          'Move left to right: 1. Scan Map to find businesses -> 2. Prospects List to filter & audit websites -> 3. Find Details to enrich emails and phones.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="campaign-switcher"]',
      popover: {
        title: 'Active Campaign Context',
        description:
          'Scanned leads save straight into your active campaign so your cities and niches never get mixed up.',
        side: 'right',
        align: 'start'
      }
    },
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: 'Next Step: 2. Outreach',
        description:
          'Once you select leads, jump to 2. Outreach to send personalized WhatsApp or Email pitches.',
        side: 'right',
        align: 'start'
      }
    }
  ],
  prospects: [
    {
      element: '[data-tour="leads-subtabs"]',
      popover: {
        title: 'Filter, Audit & Select Leads',
        description:
          'Use Prospects List to filter No Website or Weak Site leads, run bulk Site Audits, and select leads to send to Find Details or Outreach.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="campaign-switcher"]',
      popover: {
        title: 'Scope by Campaign',
        description:
          'Switch active campaigns anytime from the top-left pill or click Deactivate to browse all leads across Quarry.',
        side: 'right',
        align: 'start'
      }
    },
    {
      element: '[data-tour="guide-btn"]',
      popover: {
        title: 'Always 1 Click Away',
        description:
          'Press Ctrl+K to jump to any lead instantly, or click Guide me on any screen for quick help.',
        side: 'bottom',
        align: 'end'
      }
    }
  ],
  research: [
    {
      element: '[data-tour="leads-subtabs"]',
      popover: {
        title: 'Step 3: Find Emails & Owner Details',
        description:
          'Run deterministic OSINT here to verify real websites, emails, WhatsApp numbers, and social handles before starting Outreach.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: 'Move Straight to 2. Outreach',
        description:
          'Once emails and phone numbers are found, click 2. Outreach to message your verified list.',
        side: 'right',
        align: 'start'
      }
    }
  ],
  outreach: [
    {
      element: '[data-tour="outreach-channels"]',
      popover: {
        title: 'Pick Your Channel',
        description:
          'Switch between WhatsApp (with Anti-Ban Safe Mode), Email (Resend SMTP), Instagram, Facebook, or LinkedIn.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="outreach-queue"]',
      popover: {
        title: 'Clean Queue Filters',
        description:
          'Focus on Ready, Due Today, or Replied leads. Extra filters like Starred, Unsent, or Flagged live neatly inside the More menu.',
        side: 'right',
        align: 'start'
      }
    },
    {
      element: '[data-tour="outreach-composer"]',
      popover: {
        title: 'Review & Customize Your Pitch',
        description:
          'Every message auto-fills the business name, rating, detected website issue, and unique preview link. Pick a tone or tweak freely.',
        side: 'top',
        align: 'center'
      }
    },
    {
      element: '[data-tour="outreach-primary-actions"]',
      popover: {
        title: 'One-Click Send & Auto-Send',
        description:
          'Sync live previews or click Auto-Send All (SMTP) for chunked background sending with live progress and automatic duplicate protection.',
        side: 'bottom',
        align: 'end'
      }
    }
  ],
  pipeline: [
    {
      element: '[data-tour="results-subtabs"]',
      popover: {
        title: 'Deals Board & Daily History Together',
        description:
          'Switch between your active Deals funnel and Daily History + Resend email stats right here.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="deals-toggle"]',
      popover: {
        title: 'Focused on Active Deals',
        description:
          'Untouched New leads are hidden by default so you only see Contacted, Replied, and Won Clients. Toggle anytime if needed.',
        side: 'bottom',
        align: 'end'
      }
    }
  ],
  activity: [
    {
      element: '[data-tour="results-subtabs"]',
      popover: {
        title: 'Track Pace, Replies & Resend Bounces',
        description:
          'Daily History tracks your daily outreach goal, 14-day trend, Resend quota, and automatically labels bounced emails every 10 minutes.',
        side: 'bottom',
        align: 'start'
      }
    },
    {
      element: '[data-tour="live-status"]',
      popover: {
        title: 'Auto-Updates Live',
        description:
          'Every WhatsApp send, reply, or bulk email updates this dashboard automatically via SSE.',
        side: 'bottom',
        align: 'end'
      }
    }
  ],
  campaigns: [
    {
      element: '[data-tour="campaign-switcher"]',
      popover: {
        title: 'Fast Campaign Switching',
        description:
          'You can manage all campaign folders here, or switch/deactivate campaigns anytime from the top-left header dropdown.',
        side: 'right',
        align: 'start'
      }
    }
  ],
  templates: [
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: 'Preview Pages & Message Templates',
        description:
          'Connect your Vercel preview URLs per niche and edit default channel pitch templates here.',
        side: 'right',
        align: 'start'
      }
    }
  ],
  settings: [
    {
      element: '[data-tour="sidebar-nav"]',
      popover: {
        title: 'Local-First Integrations',
        description:
          'Connect optional Notion preview sync, Resend SMTP, or theme preferences here. Everything stays stored locally on your computer.',
        side: 'right',
        align: 'start'
      }
    }
  ]
};

export function markTourSeen() {
  try {
    localStorage.setItem(TOUR_SEEN_STORAGE_KEY, '1');
  } catch {}
}

export function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function startScreenTour(screenId: TourScreenId) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const candidates = STEP_BANK[screenId] || STEP_BANK.today;
  const visibleSteps = candidates.filter((step) => {
    if (!step.element) return true;
    if (typeof step.element === 'string') {
      const el = document.querySelector(step.element) as HTMLElement | null;
      return Boolean(el && el.offsetParent !== null);
    }
    return true;
  });

  if (visibleSteps.length === 0) return;

  const tour = driver({
    showProgress: true,
    animate: true,
    smoothScroll: true,
    allowClose: true,
    overlayOpacity: 0.58,
    stagePadding: 6,
    stageRadius: 10,
    popoverClass: 'quarry-tour-popover',
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Done',
    onDestroyed: () => {
      markTourSeen();
    },
    steps: visibleSteps
  });

  tour.drive();
}
