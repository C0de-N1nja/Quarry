const crypto = require('crypto');

const DEFAULT_TTL_DAYS = Number(process.env.PREVIEW_TTL_DAYS) || 14;
const DEFAULT_PREFIX = 'QRY';

/**
 * Generates a deterministic cross-system Business ID:
 *   <PREFIX>-<3_CHAR_REGION>-<6_CHAR_HASH>
 * Seeded from Google Place ID or normalized "name|address".
 * Acts as the idempotency key for Notion upserts and demo site lookups.
 *
 * @param {Object} lead
 * @param {string} [prefix='QRY']
 * @returns {string}
 */
function generateBusinessId(lead = {}, prefix = DEFAULT_PREFIX) {
  if (lead.business_id && /^[A-Z0-9]{2,6}-[A-Z0-9]{3}-[A-F0-9]{6}$/.test(String(lead.business_id).trim())) {
    return String(lead.business_id).trim();
  }

  const rawRegion = String(lead.city || lead.region || lead.country || 'GLB')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const regionCode = (rawRegion.slice(0, 3) || 'GLB').padEnd(3, 'X');

  const seedSource = lead.place_id
    ? `place:${String(lead.place_id).trim()}`
    : `${String(lead.business_name || '').toLowerCase().trim()}|${String(lead.address || lead.city || '').toLowerCase().trim()}`;

  const hash = crypto
    .createHash('sha256')
    .update(seedSource)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();

  const cleanPrefix = String(prefix || DEFAULT_PREFIX).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || DEFAULT_PREFIX;
  return `${cleanPrefix}-${regionCode}-${hash}`;
}

/**
 * Derives a 32-byte AES-256 key from an arbitrary string secret.
 * @param {string} secret
 * @returns {Buffer}
 */
function deriveKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

/**
 * Encrypts { bid, iat, exp } using AES-256-GCM into a URL-safe base64url token.
 * Binary layout: [12-byte IV][16-byte AuthTag][Ciphertext]
 *
 * @param {string} businessId
 * @param {Object} [options]
 * @param {string} [options.secret]
 * @param {number} [options.ttlDays]
 * @param {number} [options.nowSeconds]
 * @returns {{ token: string, iat: number, exp: number }}
 */
function encryptPreviewToken(businessId, options = {}) {
  const secret = options.secret || process.env.PREVIEW_SIGNING_SECRET;
  if (!secret) {
    throw new Error('PREVIEW_SIGNING_SECRET is not configured');
  }

  const ttlDays = options.ttlDays !== undefined ? Number(options.ttlDays) : DEFAULT_TTL_DAYS;
  const iat = options.nowSeconds !== undefined ? Math.floor(options.nowSeconds) : Math.floor(Date.now() / 1000);
  const exp = iat + Math.floor(ttlDays * 86400);

  const payload = JSON.stringify({ bid: businessId, iat, exp });
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, authTag, encrypted]);

  return {
    token: packed.toString('base64url'),
    iat,
    exp
  };
}

/**
 * Decrypts and validates an AES-256-GCM preview token.
 *
 * @param {string} token
 * @param {Object} [options]
 * @param {string} [options.secret]
 * @param {number} [options.nowSeconds]
 * @returns {{ valid: boolean, expired: boolean, bid?: string, iat?: number, exp?: number, reason?: string }}
 */
function decryptPreviewToken(token, options = {}) {
  const secret = options.secret || process.env.PREVIEW_SIGNING_SECRET;
  if (!secret) {
    return { valid: false, expired: false, reason: 'Signing secret not configured' };
  }
  if (!token || typeof token !== 'string') {
    return { valid: false, expired: false, reason: 'Missing token' };
  }

  try {
    const packed = Buffer.from(token, 'base64url');
    if (packed.length < 29) {
      return { valid: false, expired: false, reason: 'Malformed token length' };
    }

    const iv = packed.subarray(0, 12);
    const authTag = packed.subarray(12, 28);
    const ciphertext = packed.subarray(28);

    const key = deriveKey(secret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);

    if (!parsed || !parsed.bid || typeof parsed.exp !== 'number') {
      return { valid: false, expired: false, reason: 'Invalid token payload' };
    }

    const now = options.nowSeconds !== undefined ? Math.floor(options.nowSeconds) : Math.floor(Date.now() / 1000);
    if (now > parsed.exp) {
      return {
        valid: false,
        expired: true,
        bid: parsed.bid,
        iat: parsed.iat,
        exp: parsed.exp,
        reason: 'Preview link has expired'
      };
    }

    return {
      valid: true,
      expired: false,
      bid: parsed.bid,
      iat: parsed.iat,
      exp: parsed.exp
    };
  } catch (err) {
    return { valid: false, expired: false, reason: 'Invalid or tampered token' };
  }
}

/**
 * Builds a personalized preview URL for a lead.
 * Uses AES-256-GCM ?token= when PREVIEW_SIGNING_SECRET is set (or authMode === 'token'),
 * and degrades gracefully to ?businessId= when unconfigured.
 *
 * @param {Object} lead
 * @param {Object} [options]
 * @param {string} [options.baseUrl]
 * @param {string} [options.authMode] - 'token' | 'businessId' | 'static'
 * @param {string} [options.secret]
 * @param {number} [options.ttlDays]
 * @returns {{ url: string, businessId: string, mode: 'token'|'businessId'|'static', expiresAt: string|null }}
 */
function buildPreviewLink(lead, options = {}) {
  const businessId = generateBusinessId(lead);
  let baseUrl = String(options.baseUrl || process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app').replace(/\/+$/, '');
  const secret = options.secret || process.env.PREVIEW_SIGNING_SECRET;
  const authMode = options.authMode || (secret ? 'token' : 'businessId');
  const nameSlug = String(lead.business_name || businessId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || businessId.toLowerCase();

  if (options.includeBusinessSlug && !baseUrl.includes('?') && !baseUrl.endsWith(`/${nameSlug}`)) {
    baseUrl = `${baseUrl}/${nameSlug}`;
  }

  if (authMode === 'static') {
    const catSlug = String(lead.category || 'services').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'services';
    return {
      url: `${baseUrl}/${catSlug}/${nameSlug}/`,
      businessId,
      mode: 'static',
      expiresAt: null
    };
  }

  if (authMode === 'token' && secret) {
    const { token, exp } = encryptPreviewToken(businessId, {
      secret,
      ttlDays: options.ttlDays
    });
    const separator = baseUrl.includes('?') ? '&' : '?';
    return {
      url: `${baseUrl}${separator}token=${encodeURIComponent(token)}`,
      businessId,
      mode: 'token',
      expiresAt: new Date(exp * 1000).toISOString()
    };
  }

  // Graceful fallback to plain ?businessId=
  const separator = baseUrl.includes('?') ? '&' : '?';
  return {
    url: `${baseUrl}${separator}businessId=${encodeURIComponent(businessId)}`,
    businessId,
    mode: 'businessId',
    expiresAt: null
  };
}

module.exports = {
  generateBusinessId,
  encryptPreviewToken,
  decryptPreviewToken,
  buildPreviewLink,
  DEFAULT_TTL_DAYS
};
