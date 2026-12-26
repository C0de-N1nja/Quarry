'use strict';

// Shared ISO-3166-1 alpha-2 resolver used across phone, maps, and timezone services.
// Prevents naive `.slice(0, 2)` bugs (e.g. "UAE" -> "UA" Ukraine, "Turkey" -> "TU", "Germany" -> "GE" Georgia).
const COUNTRY_TO_ISO2 = {
  afghanistan: 'AF', albania: 'AL', algeria: 'DZ', argentina: 'AR', armenia: 'AM',
  australia: 'AU', aus: 'AU', austria: 'AT', azerbaijan: 'AZ',
  bahrain: 'BH', bangladesh: 'BD', belarus: 'BY', belgium: 'BE', bolivia: 'BO',
  bosnia: 'BA', brazil: 'BR', brasil: 'BR', bulgaria: 'BG',
  cambodia: 'KH', canada: 'CA', can: 'CA', chile: 'CL', china: 'CN', colombia: 'CO',
  'costa rica': 'CR', croatia: 'HR', cyprus: 'CY', czechia: 'CZ', 'czech republic': 'CZ',
  denmark: 'DK', 'dominican republic': 'DO',
  ecuador: 'EC', egypt: 'EG', estonia: 'EE', ethiopia: 'ET',
  finland: 'FI', france: 'FR',
  georgia: 'GE', germany: 'DE', deutschland: 'DE', ghana: 'GH', greece: 'GR',
  hungary: 'HU',
  iceland: 'IS', india: 'IN', indonesia: 'ID', iran: 'IR', iraq: 'IQ', ireland: 'IE',
  israel: 'IL', italy: 'IT', italia: 'IT',
  japan: 'JP', jordan: 'JO',
  kazakhstan: 'KZ', kenya: 'KE', kuwait: 'KW',
  latvia: 'LV', lebanon: 'LB', libya: 'LY', lithuania: 'LT', luxembourg: 'LU',
  malaysia: 'MY', malta: 'MT', mexico: 'MX', morocco: 'MA',
  netherlands: 'NL', holland: 'NL', 'new zealand': 'NZ', nigeria: 'NG', norway: 'NO',
  oman: 'OM',
  pakistan: 'PK', panama: 'PA', paraguay: 'PY', peru: 'PE', philippines: 'PH',
  poland: 'PL', portugal: 'PT',
  qatar: 'QA',
  romania: 'RO', russia: 'RU',
  'saudi arabia': 'SA', ksa: 'SA', serbia: 'RS', singapore: 'SG', slovakia: 'SK',
  slovenia: 'SI', 'south africa': 'ZA', 'south korea': 'KR', korea: 'KR',
  spain: 'ES', espana: 'ES', 'sri lanka': 'LK', sweden: 'SE', switzerland: 'CH',
  taiwan: 'TW', thailand: 'TH', tunisia: 'TN', turkey: 'TR', turkiye: 'TR',
  'türkiye': 'TR',
  ukraine: 'UA', 'united arab emirates': 'AE', uae: 'AE', 'abu dhabi': 'AE', dubai: 'AE',
  'united kingdom': 'GB', uk: 'GB', 'great britain': 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
  'united states': 'US', 'united states of america': 'US', usa: 'US', us: 'US',
  uruguay: 'UY', uzbekistan: 'UZ',
  venezuela: 'VE', vietnam: 'VN',
};

function resolveIso2Country(country, fallback = 'US') {
  if (!country) return fallback;
  const raw = String(country).trim();
  if (!raw) return fallback;

  const lower = raw.toLowerCase().replace(/\s+/g, ' ');
  if (COUNTRY_TO_ISO2[lower]) return COUNTRY_TO_ISO2[lower];

  // Accept valid explicit 2-letter ISO-2 codes (e.g. "TR", "ae", "de")
  if (/^[a-z]{2}$/i.test(raw)) return raw.toUpperCase();

  // Check if a full string ends with or contains a known country name (e.g. "Istanbul, Turkey")
  const parts = lower.split(/[,;|/]+/).map(p => p.trim()).filter(Boolean).reverse();
  for (const part of parts) {
    if (COUNTRY_TO_ISO2[part]) return COUNTRY_TO_ISO2[part];
  }

  return fallback;
}

module.exports = { resolveIso2Country, COUNTRY_TO_ISO2 };
