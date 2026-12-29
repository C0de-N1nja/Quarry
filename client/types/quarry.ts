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
  opted_out?: boolean;
  tags?: string[];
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
  audit_summary?: string | Record<string, any> | null;
  osint_evidence?: string | Record<string, any> | null;
  tech_primary?: string | null;
  tech_builder?: string | null;
  tech_detected_json?: string | null;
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
  sequence_step?: number;
  contacted_at?: string | null;
  last_sequence_sent_at?: string | null;
  follow_up_at?: string | null;
  last_contact_channel?: string | null;
  deal_value?: number;
  isNewInRun?: boolean;
}

export interface CityCoverageTile {
  label: string;
  lat: number;
  lng: number;
  south?: number;
  north?: number;
  west?: number;
  east?: number;
  radiusMeters: number;
  zoom: number;
  status: 'covered' | 'remaining';
  source: 'recorded' | 'inferred' | 'none';
  savedInTile: number;
  recordedLeadsFound?: number;
  scannedAt?: string | null;
}

export interface CityCoverage {
  success: boolean;
  keyword: string;
  city: string;
  keywordKey?: string;
  cityKey?: string;
  countryCode?: string;
  savedLeadsCount: number;
  totalTiles: number;
  coveredCount: number;
  remainingCount: number;
  densityThreshold?: number;
  tiles: CityCoverageTile[];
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
