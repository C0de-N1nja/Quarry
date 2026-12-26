'use strict';

const { resolveIso2Country } = require('./iso-country');

const ARABIC_COUNTRIES = new Set(['AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'EG', 'JO', 'LB', 'IQ', 'MA', 'TN']);
const GERMAN_COUNTRIES = new Set(['DE', 'AT', 'CH']);
const SPANISH_COUNTRIES = new Set(['ES', 'MX', 'CO', 'AR', 'CL', 'PE', 'EC', 'UY', 'PA', 'CR']);
const FRENCH_COUNTRIES = new Set(['FR', 'BE', 'CA']);
const PORTUGUESE_COUNTRIES = new Set(['PT', 'BR']);

const LOCAL_NICHE_MAP = {
  dentist: {
    tr: ['diş kliniği', 'diş hekimi'],
    ar: ['عيادة أسنان'],
    de: ['Zahnarzt', 'Zahnklinik'],
    es: ['dentista', 'clínica dental'],
    fr: ['dentiste', 'clinique dentaire'],
    pt: ['dentista', 'clínica odontológica'],
    it: ['dentista', 'studio dentistico'],
    nl: ['tandarts'],
    ja: ['歯科医院'],
  },
  lawyer: {
    tr: ['avukat', 'hukuk bürosu'],
    ar: ['محامي', 'مكتب محاماة'],
    de: ['Rechtsanwalt'],
    es: ['abogado'],
    fr: ['avocat'],
    pt: ['advogado'],
    it: ['avvocato'],
    nl: ['advocaat'],
    ja: ['弁護士'],
  },
  plumber: {
    tr: ['tesisatçı'],
    ar: ['سباك'],
    de: ['Klempner'],
    es: ['fontanero', 'plomero'],
    fr: ['plombier'],
    pt: ['encanador'],
    it: ['idraulico'],
    nl: ['loodgieter'],
    ja: ['水道修理'],
  },
  clinic: {
    tr: ['klinik', 'poliklinik'],
    ar: ['عيادة'],
    de: ['Klinik'],
    es: ['clínica'],
    fr: ['clinique'],
    pt: ['clínica'],
    it: ['clinica'],
    nl: ['kliniek'],
    ja: ['クリニック'],
  },
  salon: {
    tr: ['kuaför', 'güzellik salonu'],
    ar: ['صالون تجميل'],
    de: ['Friseur'],
    es: ['salón de belleza'],
    fr: ['salon de coiffure'],
    pt: ['salão de beleza'],
    it: ['parrucchiere'],
    nl: ['kapper'],
    ja: ['美容室'],
  },
  restaurant: {
    tr: ['restoran'],
    ar: ['مطعم'],
    de: ['Restaurant'],
    es: ['restaurante'],
    fr: ['restaurant'],
    pt: ['restaurante'],
    it: ['ristorante'],
    nl: ['restaurant'],
    ja: ['レストラン'],
  },
  gym: {
    tr: ['spor salonu'],
    ar: ['نادي رياضي'],
    de: ['Fitnessstudio'],
    es: ['gimnasio'],
    fr: ['salle de sport'],
    pt: ['academia'],
    it: ['palestra'],
    nl: ['sportschool'],
    ja: ['ジム'],
  },
};

function langForIso2(iso2) {
  if (iso2 === 'TR') return 'tr';
  if (ARABIC_COUNTRIES.has(iso2)) return 'ar';
  if (GERMAN_COUNTRIES.has(iso2)) return 'de';
  if (SPANISH_COUNTRIES.has(iso2)) return 'es';
  if (FRENCH_COUNTRIES.has(iso2)) return 'fr';
  if (PORTUGUESE_COUNTRIES.has(iso2)) return 'pt';
  if (iso2 === 'IT') return 'it';
  if (iso2 === 'NL') return 'nl';
  if (iso2 === 'JP') return 'ja';
  return null;
}

/**
 * Returns [originalNiche, ...localTranslations] for a given country/ISO-2.
 * Always keeps English/original first and deduplicates.
 */
function expandNicheKeywords(niche, countryOrIso2) {
  const base = String(niche || '').trim();
  if (!base) return [];
  const iso2 = resolveIso2Country(countryOrIso2, '');
  const lang = langForIso2(iso2);
  if (!lang) return [base];

  const lower = base.toLowerCase();
  const key = Object.keys(LOCAL_NICHE_MAP).find(k => lower.includes(k) || (k === 'dentist' && lower.includes('dental')));
  if (!key) return [base];

  const extras = LOCAL_NICHE_MAP[key][lang] || [];
  return Array.from(new Set([base, ...extras]));
}

module.exports = { expandNicheKeywords, LOCAL_NICHE_MAP, langForIso2 };
