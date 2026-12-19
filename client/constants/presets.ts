export const PRESET_COUNTRIES = [
  'United Kingdom',
  'United States',
  'United Arab Emirates',
  'Ireland',
  'Netherlands',
  'Kuwait',
  'Qatar',
  'Saudi Arabia',
  'Singapore',
  'Australia',
  'Canada',
  'Spain',
  'Portugal',
  'Italy',
  'Germany',
  'France',
  'South Africa',
  'Pakistan',
];

export const COUNTRY_SHORT_SUFFIX: Record<string, string> = {
  'united kingdom': 'UK',
  'uk': 'UK',
  'united states': 'USA',
  'usa': 'USA',
  'united arab emirates': 'UAE',
  'uae': 'UAE',
  'australia': 'Australia',
  'canada': 'Canada',
};

export const COUNTRY_CITIES: Record<string, string[]> = {
  'United Kingdom': ['London', 'Manchester', 'Birmingham', 'Leeds', 'Bristol', 'Liverpool', 'Glasgow', 'Edinburgh', 'Sheffield'],
  'United States': ['New York, NY', 'Austin, TX', 'Miami, FL', 'Houston, TX', 'Dallas, TX', 'Los Angeles, CA', 'Chicago, IL'],
  'United Arab Emirates': ['Dubai', 'Abu Dhabi', 'Sharjah'],
  'Ireland': ['Dublin', 'Cork', 'Galway', 'Limerick'],
  'Netherlands': ['Amsterdam', 'Rotterdam', 'Utrecht', 'The Hague', 'Eindhoven'],
  'Kuwait': ['Salmiya', 'Kuwait City', 'Hawally'],
  'Qatar': ['Doha', 'Al Wakrah'],
  'Saudi Arabia': ['Riyadh', 'Jeddah', 'Dammam'],
  'Singapore': ['Singapore'],
  'Australia': ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Hobart'],
  'Canada': ['Toronto', 'Vancouver', 'Montreal', 'Calgary'],
  'Spain': ['Madrid', 'Barcelona', 'Marbella', 'Valencia', 'Malaga'],
  'Portugal': ['Lisbon', 'Porto', 'Faro'],
  'Italy': ['Milan', 'Rome', 'Florence', 'Turin'],
  'Germany': ['Berlin', 'Munich', 'Hamburg', 'Frankfurt'],
  'France': ['Paris', 'Lyon', 'Marseille', 'Nice'],
  'South Africa': ['Cape Town', 'Johannesburg', 'Durban'],
  'Pakistan': ['Lahore', 'Islamabad', 'Karachi', 'Gujranwala'],
};

export function formatCampaignLocation(city: string, country: string): string {
  const cleanCity = (city || '').trim();
  const cleanCountry = (country || '').trim();
  if (!cleanCity) return cleanCountry;
  if (!cleanCountry) return cleanCity;
  const suffix = COUNTRY_SHORT_SUFFIX[cleanCountry.toLowerCase()] || cleanCountry;
  const lowerCity = cleanCity.toLowerCase();
  if (lowerCity.includes(suffix.toLowerCase()) || lowerCity.includes(cleanCountry.toLowerCase())) {
    return cleanCity;
  }
  return `${cleanCity}, ${suffix}`;
}

export const PRESET_CITIES = [
  'London, UK',
  'Manchester, UK',
  'Birmingham, UK',
  'Dublin, Ireland',
  'Amsterdam, Netherlands',
  'Dubai, UAE',
  'Salmiya, Kuwait',
  'Singapore',
  'New York, NY',
  'Austin, TX',
  'Dallas, TX',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Chicago, IL',
  'Sydney, Australia',
  'Melbourne, Australia',
  'Toronto, Canada',
];

export const PRESET_NICHES = [
  'Dentist',
  'Cafe',
  'Restaurant',
  'Beauty Salon',
  'Barbershop',
  'Gym & Fitness',
  'Roofing',
  'Plumbing',
  'HVAC',
  'Flooring & Tiling',
  'Electrician',
  'Landscaping',
  'Chiropractor',
  'Med Spa',
  'Auto Detailing',
  'Law Firm',
  'Real Estate',
  'Solar Installation',
  'Kitchen Remodeling',
];

export function normalizeNicheFolder(rawNiche?: string | null): string {
  const clean = String(rawNiche || '').trim();
  if (!clean) return 'General';
  const lower = clean.toLowerCase();
  if (/\b(dentist|dentists|dental|orthodont)\b/.test(lower)) return 'Dentist';
  if (/\b(cafe|cafes|coffee\s*shop|coffee\s*house|espresso)\b/.test(lower)) return 'Cafe';
  if (/\b(restaurant|restaurants|bistro|eatery|diner)\b/.test(lower)) return 'Restaurant';
  if (/\b(roof|roofer|roofers|roofing)\b/.test(lower)) return 'Roofing';
  if (/\b(plumb|plumber|plumbers|plumbing)\b/.test(lower)) return 'Plumbing';
  if (/\b(hvac|heating|air\s*conditioning)\b/.test(lower)) return 'HVAC';
  if (/\b(floor|flooring|tiling|tile)\b/.test(lower)) return 'Flooring & Tiling';
  if (/\b(salon|beauty\s*salon|hair\s*salon)\b/.test(lower)) return 'Beauty Salon';
  if (/\b(barber|barbershop)\b/.test(lower)) return 'Barbershop';
  if (/\b(gym|fitness|pilates|crossfit)\b/.test(lower)) return 'Gym & Fitness';
  if (/\b(med\s*spa|medspa|aesthetic|dermatolog)\b/.test(lower)) return 'Med Spa';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export const CITY_COORDS: Record<string, [number, number]> = {
  'dubai, uae': [25.2048, 55.2708],
  'dubai': [25.2048, 55.2708],
  'new york, ny': [40.7128, -74.006],
  'new york': [40.7128, -74.006],
  'nyc': [40.7128, -74.006],
  'austin, tx': [30.2672, -97.7431],
  'austin': [30.2672, -97.7431],
  'dallas, tx': [32.7767, -96.797],
  'dallas': [32.7767, -96.797],
  'houston, tx': [29.7604, -95.3698],
  'houston': [29.7604, -95.3698],
  'los angeles, ca': [34.0522, -118.2437],
  'los angeles': [34.0522, -118.2437],
  'miami, fl': [25.7617, -80.1918],
  'miami': [25.7617, -80.1918],
  'chicago, il': [41.8781, -87.6298],
  'chicago': [41.8781, -87.6298],
  'london, uk': [51.5074, -0.1278],
  'london': [51.5074, -0.1278],
  'manchester, uk': [53.4808, -2.2426],
  'birmingham, uk': [52.4862, -1.8904],
  'leeds, uk': [53.8008, -1.5491],
  'bristol, uk': [51.4545, -2.5879],
  'dublin, ireland': [53.3498, -6.2603],
  'dublin': [53.3498, -6.2603],
  'amsterdam, netherlands': [52.3676, 4.9041],
  'amsterdam': [52.3676, 4.9041],
  'rotterdam, netherlands': [51.9244, 4.4777],
  'singapore': [1.3521, 103.8198],
  'doha, qatar': [25.2854, 51.531],
  'riyadh, saudi arabia': [24.7136, 46.6753],
  'lisbon, portugal': [38.7223, -9.1393],
  'marbella, spain': [36.5101, -4.8824],
  'sydney, au': [-33.8688, 151.2093],
  'sydney': [-33.8688, 151.2093],
  'melbourne, au': [-37.8136, 144.9631],
  'melbourne': [-37.8136, 144.9631],
  'hobart, tas': [-42.8821, 147.3272],
  'hobart': [-42.8821, 147.3272],
  'toronto, ca': [43.6532, -79.3832],
  'toronto': [43.6532, -79.3832],
  'salmiya, kuwait': [29.3339, 48.0761],
  'salmiya': [29.3339, 48.0761],
  'kuwait city, kuwait': [29.3759, 47.9774],
  'kuwait': [29.3759, 47.9774],
};

const geocodeCache = new Map<string, [number, number]>();

export function resolveCityCoords(query?: string): [number, number] | null {
  const clean = String(query || '').trim().toLowerCase();
  if (!clean) return null;
  if (CITY_COORDS[clean]) return CITY_COORDS[clean];
  if (geocodeCache.has(clean)) return geocodeCache.get(clean)!;
  const cityPart = clean.split(',')[0].trim();
  if (cityPart && CITY_COORDS[cityPart]) return CITY_COORDS[cityPart];
  return null;
}

export async function geocodeCity(query?: string): Promise<[number, number] | null> {
  const instant = resolveCityCoords(query);
  if (instant) return instant;
  const clean = String(query || '').trim();
  if (!clean) return null;
  const cacheKey = clean.toLowerCase();
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(clean)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = Number(data[0].lat);
      const lon = Number(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const coords: [number, number] = [lat, lon];
        geocodeCache.set(cacheKey, coords);
        return coords;
      }
    }
  } catch {}
  return null;
}

