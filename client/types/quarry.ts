export interface BusinessItem {
  id: string | number;
  business_name: string;
  category: string;
  rating: number;
  reviews_count: number;
  phone?: string;
  email?: string;
  website?: string | null;
  has_no_website?: number | boolean | null;
  website_status?: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
  opportunity_score?: number;
  is_reviewed?: boolean;
  is_interested?: boolean;
  notes?: string;
  status?: string;
  source?: string;
  maturity?: 'New Listing' | 'Established' | 'Veteran';
  hours?: string;
  facebook_url?: string;
  instagram_url?: string;
  social_profiles?: Record<string, any> | null;
  business_id?: string;
  notion_page_id?: string;
  notion_page_url?: string;
  preview_url?: string;
  preview_opens?: number;
  last_opened_at?: string | null;
  campaign_id?: number | null;
  audit_overall_score?: number | null;
  audit_problems_count?: number | null;
  sig_ad_leaking?: string | null;
  sig_no_ssl?: string | null;
  sig_not_mobile?: string | null;
  sig_outdated?: string | null;
  sig_no_booking?: string | null;
  sig_no_form?: string | null;
  sig_no_call?: string | null;
  sig_diy_builder?: string | null;
  sig_blocks_ai?: string | null;
  executive_summary?: string;
  pitch_angle?: string;
  targets?: string[];
  products?: string[];
  problems?: string[];
  gaps?: {
    severity: 'critical' | 'warning' | 'info';
    title: string;
    description: string;
  }[];
  competitors?: {
    name: string;
    rating: number;
    reviews_count: number;
    has_website: boolean;
  }[];
  outreach_history?: {
    id: string;
    channel: 'whatsapp' | 'email' | 'phone';
    date: string;
    notes: string;
    admin_email_used?: string;
  }[];
}

export interface TargetSpace {
  regionLabel: string;
  savedLeadsCount: number;
  strategyNotes: string;
  checklist: {
    id: string;
    text: string;
    completed: boolean;
  }[];
}

export interface SearchResult {
  regionLabel: string;
  center: [number, number];
  radiusKm: number;
  businesses: BusinessItem[];
  total: number;
  reviewedCount: number;
  leftCount: number;
}
