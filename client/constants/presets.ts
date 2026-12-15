export const PRESET_CITIES = [
  'Dubai, UAE',
  'New York, NY',
  'Austin, TX',
  'Dallas, TX',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Chicago, IL',
  'London, UK',
  'Sydney, AU',
  'Melbourne, AU',
  'Hobart, TAS',
  'Toronto, CA',
];

export const PRESET_NICHES = [
  'Dentist',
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

