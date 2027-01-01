const db = require('../db/database');
const { isSocialOrAggregator, extractSocialUrls, classifyWebsiteUrl } = require('../services/social-domains');
const phoneService = require('../services/phone-service');
const { STAGES, normalizeStage } = require('../../shared/stages');

/**
 * Lead Model: Encapsulates database queries and persistence for prospective clients.
 */
class Lead {
  static findAll({ status, search, category, country, tier, batchMode, contactChannel, city, ratingFilter, reviewsFilter, noteFilter, auditFilter, includeTest = false, limit = 100, offset = 0 } = {}) {
    let query = `
      SELECT 
        l.*,
        c.email,
        c.email_type,
        c.contact_name,
        c.contact_title,
        c.is_mx_valid,
        c.holehe_results,
        c.whatsapp,
        c.avatar_url,
        c.gravatar_data,
        c.social_links AS contact_social_links,
        wa.overall_score AS audit_overall_score,
        CAST(json_extract(wa.audit_data, '$.problems_count') AS INTEGER) AS audit_problems_count,
        json_extract(wa.audit_data, '$.signals.ad_spend_leaking.status') AS sig_ad_leaking,
        json_extract(wa.audit_data, '$.signals.no_secure_connection.status') AS sig_no_ssl,
        json_extract(wa.audit_data, '$.signals.not_mobile_friendly.status') AS sig_not_mobile,
        json_extract(wa.audit_data, '$.signals.outdated_site.status') AS sig_outdated,
        json_extract(wa.audit_data, '$.signals.no_online_booking.status') AS sig_no_booking,
        json_extract(wa.audit_data, '$.signals.no_contact_form.status') AS sig_no_form,
        json_extract(wa.audit_data, '$.signals.no_click_to_call.status') AS sig_no_call,
        json_extract(wa.audit_data, '$.signals.built_with_diy_builder.status') AS sig_diy_builder,
        json_extract(wa.audit_data, '$.signals.blocks_ai_search.status') AS sig_blocks_ai,
        json_extract(wa.audit_data, '$.tech_stack.primary_tech') AS tech_primary,
        json_extract(wa.audit_data, '$.tech_stack.builder') AS tech_builder,
        json_extract(wa.audit_data, '$.tech_stack.detected_list') AS tech_detected_json
      FROM leads l
      LEFT JOIN contacts c ON l.id = c.lead_id
      LEFT JOIN website_audits wa ON l.id = wa.lead_id
      WHERE 1=1
    `;
    const params = [];

    if (!includeTest) {
      query += ' AND (l.is_test = 0 OR l.is_test IS NULL)';
      if (status !== 'lost' && status !== 'archived') { query += " AND (l.status IS NULL OR (l.status != 'lost' AND l.status != 'archived'))"; }
    }

    if (status === 'no_website') {
      query += " AND (l.has_no_website = 1 OR l.website IS NULL OR l.website = '' OR l.website_status IN ('no_website', 'social_only', 'directory_only'))";
    } else if (status === 'in_local_pack') {
      query += " AND l.in_local_pack = 1";
    } else if (status === 'outside_local_pack') {
      query += " AND (l.in_local_pack = 0 AND l.maps_rank > 3)";
    } else if (status === 'unclaimed') {
      query += " AND l.is_unclaimed = 1";
    } else if (status === 'follow_up' || status === 'followup_due') {
      query += " AND l.follow_up_at IS NOT NULL AND date(l.follow_up_at) <= date('now', 'localtime') AND (l.status IS NULL OR l.status NOT IN ('replied', 'won', 'lost', 'archived'))";
    } else if (status && status !== 'all') {
      const normalizedStatus = normalizeStage(status);
      query += ' AND l.status = ?';
      params.push(normalizedStatus);
    }

    if (contactChannel === 'has_email') {
      query += " AND (c.email IS NOT NULL AND c.email != '')";
    } else if (contactChannel === 'has_whatsapp') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NOT NULL AND c.whatsapp != '')";
    } else if (contactChannel === 'has_social') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND ((l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))";
    } else if (contactChannel === 'social_all') {
      query += " AND (c.email IS NULL OR c.email = '') AND ((c.whatsapp IS NOT NULL AND c.whatsapp != '') OR (l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))";
    } else if (contactChannel === 'phone_only') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND (l.phone IS NOT NULL AND l.phone != '')";
    } else if (contactChannel === 'has_notes') {
      query += " AND (l.notes IS NOT NULL AND TRIM(l.notes) != '')";
    }

    if (tier === 'gold') {
      query += " AND (l.has_no_website = 1 OR l.website IS NULL OR l.website = '' OR l.website_status IN ('no_website', 'social_only', 'directory_only')) AND (l.rating >= 4.5 AND l.reviews_count >= 10 AND l.phone IS NOT NULL)";
    }

    // Google Star Rating Filter
    if (ratingFilter === '5' || ratingFilter === '5_star') {
      query += ' AND ROUND(l.rating) = 5';
    } else if (ratingFilter === '4' || ratingFilter === '4_star') {
      query += ' AND ROUND(l.rating) = 4';
    } else if (ratingFilter === '3' || ratingFilter === '3_star') {
      query += ' AND ROUND(l.rating) = 3';
    } else if (ratingFilter === '2' || ratingFilter === '2_star') {
      query += ' AND ROUND(l.rating) = 2';
    } else if (ratingFilter === '1' || ratingFilter === '1_star') {
      query += ' AND ROUND(l.rating) = 1';
    } else if (ratingFilter === '4.5') {
      query += ' AND l.rating >= 4.5';
    } else if (ratingFilter === '4.0') {
      query += ' AND l.rating >= 4.0';
    } else if (ratingFilter === 'under_4') {
      query += ' AND (l.rating > 0 AND l.rating < 4.0)';
    } else if (ratingFilter === 'unrated') {
      query += ' AND (l.rating IS NULL OR l.rating = 0)';
    }

    // Review Count Filter
    if (reviewsFilter === 'has_reviews') {
      query += ' AND l.reviews_count > 0';
    } else if (reviewsFilter === '50_plus') {
      query += ' AND l.reviews_count >= 50';
    } else if (reviewsFilter === '10_to_50') {
      query += ' AND (l.reviews_count >= 10 AND l.reviews_count < 50)';
    } else if (reviewsFilter === 'under_10') {
      query += ' AND (l.reviews_count > 0 AND l.reviews_count < 10)';
    } else if (reviewsFilter === 'no_reviews') {
      query += ' AND (l.reviews_count IS NULL OR l.reviews_count = 0)';
    }

    // Notes & Tag Filters
    if (noteFilter === 'has_notes') {
      query += " AND ((l.notes IS NOT NULL AND TRIM(l.notes) != '') OR (l.tags IS NOT NULL AND TRIM(l.tags) != ''))";
    } else if (noteFilter === 'no_notes') {
      query += " AND (l.notes IS NULL OR TRIM(l.notes) = '') AND (l.tags IS NULL OR TRIM(l.tags) = '')";
    } else if (noteFilter === 'high_intent') {
      query += " AND (l.notes LIKE '%High Intent%' OR l.tags LIKE '%High Intent%')";
    } else if (noteFilter === 'called_owner') {
      query += " AND (l.notes LIKE '%Called Owner%' OR l.tags LIKE '%Called Owner%')";
    } else if (noteFilter === 'needs_redesign') {
      query += " AND (l.notes LIKE '%Needs Redesign%' OR l.tags LIKE '%Needs Redesign%')";
    } else if (noteFilter === 'follow_up') {
      query += " AND (l.notes LIKE '%Follow Up%' OR l.tags LIKE '%Follow Up%')";
    } else if (noteFilter && noteFilter.startsWith('tag:')) {
      query += " AND (l.notes LIKE ? OR l.tags LIKE ?)";
      const tagVal = `%${noteFilter.slice(4)}%`;
      params.push(tagVal, tagVal);
    }

    // Website & Technical Audit Filters
    if (auditFilter === 'slow') {
      query += " AND l.id IN (SELECT lead_id FROM website_audits WHERE performance_score < 50)";
    } else if (auditFilter === 'fast') {
      query += " AND l.id IN (SELECT lead_id FROM website_audits WHERE performance_score >= 80)";
    } else if (auditFilter === 'insecure') {
      query += " AND (l.website LIKE 'http://%' OR l.id IN (SELECT lead_id FROM website_audits WHERE (security_score < 50 OR audit_data LIKE '%\"is_https\":false%')))";
    }

    if (category && category !== 'all') {
      query += ' AND lower(TRIM(l.category)) = lower(TRIM(?))';
      params.push(category);
    }

    if (country && country !== 'all') {
      query += ' AND lower(TRIM(l.country)) = lower(TRIM(?))';
      params.push(country);
    }

    if (city && city !== 'all') {
      query += ' AND lower(TRIM(l.city)) = lower(TRIM(?))';
      params.push(city);
    }

    if (search) {
      query += ' AND (l.business_name LIKE ? OR l.website LIKE ? OR l.city LIKE ? OR l.phone LIKE ?)';
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }

    if (batchMode === 'today') {
      const todayLimit = (limit && limit !== 10000) ? parseInt(limit, 10) : 143;
      query += ' ORDER BY (CASE WHEN l.has_no_website = 1 THEN 0 ELSE 1 END), l.rating DESC, l.reviews_count DESC, l.id DESC LIMIT ? OFFSET ?';
      params.push(todayLimit, parseInt(offset, 10) || 0);
    } else {
      query += ' ORDER BY l.id DESC';
      const parsedLimit = limit === null || limit === undefined || limit === 'all' ? null : parseInt(limit, 10);
      const parsedOffset = parseInt(offset, 10) || 0;
      if (parsedLimit && parsedLimit > 0) {
        query += ' LIMIT ? OFFSET ?';
        params.push(parsedLimit, parsedOffset);
      } else if (parsedOffset > 0) {
        query += ' LIMIT -1 OFFSET ?';
        params.push(parsedOffset);
      }
    }

    return db.prepare(query).all(...params);
  }

  static count({ status, search, category, country, tier, batchMode, contactChannel, city, ratingFilter, reviewsFilter, noteFilter, auditFilter, includeTest = false } = {}) {
    let query = `
      SELECT COUNT(*) as total 
      FROM leads l 
      LEFT JOIN contacts c ON l.id = c.lead_id 
      WHERE 1=1
    `;
    const params = [];

    if (!includeTest) {
      query += ' AND (l.is_test = 0 OR l.is_test IS NULL)';
      if (status !== 'lost' && status !== 'archived') { query += " AND (l.status IS NULL OR (l.status != 'lost' AND l.status != 'archived'))"; }
    }

    if (status === 'no_website') {
      query += " AND (l.has_no_website = 1 OR l.website IS NULL OR l.website = '' OR l.website_status IN ('no_website', 'social_only', 'directory_only'))";
    } else if (status === 'in_local_pack') {
      query += " AND l.in_local_pack = 1";
    } else if (status === 'outside_local_pack') {
      query += " AND (l.in_local_pack = 0 AND l.maps_rank > 3)";
    } else if (status === 'unclaimed') {
      query += " AND l.is_unclaimed = 1";
    } else if (status === 'follow_up' || status === 'followup_due') {
      query += " AND l.follow_up_at IS NOT NULL AND date(l.follow_up_at) <= date('now', 'localtime') AND (l.status IS NULL OR l.status NOT IN ('replied', 'won', 'lost', 'archived'))";
    } else if (status && status !== 'all') {
      const normalizedStatus = normalizeStage(status);
      query += ' AND l.status = ?';
      params.push(normalizedStatus);
    }

    if (contactChannel === 'has_email') {
      query += " AND (c.email IS NOT NULL AND c.email != '')";
    } else if (contactChannel === 'has_whatsapp') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NOT NULL AND c.whatsapp != '')";
    } else if (contactChannel === 'has_social') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND ((l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))";
    } else if (contactChannel === 'social_all') {
      query += " AND (c.email IS NULL OR c.email = '') AND ((c.whatsapp IS NOT NULL AND c.whatsapp != '') OR (l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))";
    } else if (contactChannel === 'phone_only') {
      query += " AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND (l.phone IS NOT NULL AND l.phone != '')";
    } else if (contactChannel === 'has_notes') {
      query += " AND (l.notes IS NOT NULL AND TRIM(l.notes) != '')";
    }

    if (tier === 'gold') {
      query += " AND (l.has_no_website = 1 OR l.website IS NULL OR l.website = '' OR l.website_status IN ('no_website', 'social_only', 'directory_only')) AND (l.rating >= 4.5 AND l.reviews_count >= 10 AND l.phone IS NOT NULL)";
    }

    // Google Star Rating Filter
    if (ratingFilter === '5' || ratingFilter === '5_star') {
      query += ' AND ROUND(l.rating) = 5';
    } else if (ratingFilter === '4' || ratingFilter === '4_star') {
      query += ' AND ROUND(l.rating) = 4';
    } else if (ratingFilter === '3' || ratingFilter === '3_star') {
      query += ' AND ROUND(l.rating) = 3';
    } else if (ratingFilter === '2' || ratingFilter === '2_star') {
      query += ' AND ROUND(l.rating) = 2';
    } else if (ratingFilter === '1' || ratingFilter === '1_star') {
      query += ' AND ROUND(l.rating) = 1';
    } else if (ratingFilter === '4.5') {
      query += ' AND l.rating >= 4.5';
    } else if (ratingFilter === '4.0') {
      query += ' AND l.rating >= 4.0';
    } else if (ratingFilter === 'under_4') {
      query += ' AND (l.rating > 0 AND l.rating < 4.0)';
    } else if (ratingFilter === 'unrated') {
      query += ' AND (l.rating IS NULL OR l.rating = 0)';
    }

    // Review Count Filter
    if (reviewsFilter === 'has_reviews') {
      query += ' AND l.reviews_count > 0';
    } else if (reviewsFilter === '50_plus') {
      query += ' AND l.reviews_count >= 50';
    } else if (reviewsFilter === '10_to_50') {
      query += ' AND (l.reviews_count >= 10 AND l.reviews_count < 50)';
    } else if (reviewsFilter === 'under_10') {
      query += ' AND (l.reviews_count > 0 AND l.reviews_count < 10)';
    } else if (reviewsFilter === 'no_reviews') {
      query += ' AND (l.reviews_count IS NULL OR l.reviews_count = 0)';
    }

    // Notes & Tag Filters
    if (noteFilter === 'has_notes') {
      query += " AND ((l.notes IS NOT NULL AND TRIM(l.notes) != '') OR (l.tags IS NOT NULL AND TRIM(l.tags) != ''))";
    } else if (noteFilter === 'no_notes') {
      query += " AND (l.notes IS NULL OR TRIM(l.notes) = '') AND (l.tags IS NULL OR TRIM(l.tags) = '')";
    } else if (noteFilter === 'high_intent') {
      query += " AND (l.notes LIKE '%High Intent%' OR l.tags LIKE '%High Intent%')";
    } else if (noteFilter === 'called_owner') {
      query += " AND (l.notes LIKE '%Called Owner%' OR l.tags LIKE '%Called Owner%')";
    } else if (noteFilter === 'needs_redesign') {
      query += " AND (l.notes LIKE '%Needs Redesign%' OR l.tags LIKE '%Needs Redesign%')";
    } else if (noteFilter === 'follow_up') {
      query += " AND (l.notes LIKE '%Follow Up%' OR l.tags LIKE '%Follow Up%')";
    } else if (noteFilter && noteFilter.startsWith('tag:')) {
      query += " AND (l.notes LIKE ? OR l.tags LIKE ?)";
      const tagVal = `%${noteFilter.slice(4)}%`;
      params.push(tagVal, tagVal);
    }

    // Website & Technical Audit Filters
    if (auditFilter === 'slow') {
      query += " AND l.id IN (SELECT lead_id FROM website_audits WHERE performance_score < 50)";
    } else if (auditFilter === 'fast') {
      query += " AND l.id IN (SELECT lead_id FROM website_audits WHERE performance_score >= 80)";
    } else if (auditFilter === 'insecure') {
      query += " AND (l.website LIKE 'http://%' OR l.id IN (SELECT lead_id FROM website_audits WHERE (security_score < 50 OR audit_data LIKE '%\"is_https\":false%')))";
    }

    if (category && category !== 'all') {
      query += ' AND lower(TRIM(l.category)) = lower(TRIM(?))';
      params.push(category);
    }

    if (country && country !== 'all') {
      query += ' AND lower(TRIM(l.country)) = lower(TRIM(?))';
      params.push(country);
    }

    if (city && city !== 'all') {
      query += ' AND lower(TRIM(l.city)) = lower(TRIM(?))';
      params.push(city);
    }

    if (search) {
      query += ' AND (l.business_name LIKE ? OR l.website LIKE ? OR l.city LIKE ? OR l.phone LIKE ?)';
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }

    const res = db.prepare(query).get(...params);
    const total = res ? res.total : 0;
    return batchMode === 'today' ? Math.min(143, total) : total;
  }

  static findById(id) {
    return db.prepare(`
      SELECT
        l.*,
        c.email AS email,
        c.email_type AS email_type,
        c.contact_name AS contact_name,
        c.contact_title AS contact_title,
        c.social_links AS contact_social_links
      FROM leads l
      LEFT JOIN contacts c ON c.lead_id = l.id
      WHERE l.id = ?
      ORDER BY c.id DESC
      LIMIT 1
    `).get(id);
  }

  static findByWebsiteOrName(website, business_name) {
    return db.prepare(`
      SELECT id FROM leads 
      WHERE (website IS NOT NULL AND website != '' AND website = ?)
         OR business_name = ?
    `).get(website, business_name);
  }

  static create({
    business_name,
    website = null,
    maps_link = null,
    phone = null,
    address = null,
    city = null,
    category = 'General',
    rating = 0,
    reviews_count = 0,
    source = 'manual',
    status = STAGES.NEW,
    place_id = null,
    google_category = null,
    search_keyword = null,
    business_status = 'OPERATIONAL',
    country = null,
    timezone = null,
    facebook_url = null,
    instagram_url = null,
    phone_e164 = null,
    phone_type = 'unknown',
    carrier = null,
    maps_rank = null,
    in_local_pack = 0,
    is_unclaimed = 0,
    latitude = null,
    longitude = null,
    lat = null,
    lng = null,
    is_test = 0
  }) {
    let fb = facebook_url;
    let ig = instagram_url;
    if (website) {
      const extracted = extractSocialUrls(website);
      if (!fb && extracted.facebook_url) fb = extracted.facebook_url;
      if (!ig && extracted.instagram_url) ig = extracted.instagram_url;
    }
    const finalLat = latitude !== undefined && latitude !== null ? latitude : (lat !== undefined && lat !== null ? lat : null);
    const finalLng = longitude !== undefined && longitude !== null ? longitude : (lng !== undefined && lng !== null ? lng : null);
    const e164 = phone_e164 || (phone ? phoneService.normalizeNumber(phone, country || 'US') : null);
    const stmt = db.prepare(`
      INSERT INTO leads (
        business_name, website, maps_link, phone, address, city, category,
        rating, reviews_count, source, status,
        place_id, google_category, search_keyword, business_status,
        country, timezone, facebook_url, instagram_url,
        phone_e164, phone_type, carrier, maps_rank, in_local_pack, is_unclaimed,
        latitude, longitude, lat, lng, is_test
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      business_name, website, maps_link, phone, address, city, category,
      rating, reviews_count, source, normalizeStage(status),
      place_id, google_category, search_keyword, business_status,
      country, timezone, fb, ig,
      e164, phone_type, carrier, maps_rank, in_local_pack ? 1 : 0, is_unclaimed ? 1 : 0,
      finalLat, finalLng, finalLat, finalLng, is_test ? 1 : 0
    );
    return this.findById(info.lastInsertRowid);
  }

  static scoreLead(l) {
    if (!l) return 0;
    let s = 0;
    if (l.place_id) s += 4;
    if (l.phone && String(l.phone).trim().length > 5) s += 3;
    if (l.address && String(l.address).trim().length > 5) s += 3;
    if (l.rating && Number(l.rating) > 0) s += 2;
    if (l.reviews_count && Number(l.reviews_count) > 0) s += 2;
    if (l.maps_link && String(l.maps_link).trim().length > 5) s += 2;
    if (l.has_no_website === 1) s += 2;
    if (l.website && String(l.website).trim().length > 5) s += 1;
    return s;
  }

  static insertBatch(leads) {
    const insertStmt = db.prepare(`
      INSERT INTO leads (
        business_name, website, maps_link, phone, address, city, category,
        rating, reviews_count, reviews_json, source, status, has_no_website, website_status, showcase_niche,
        place_id, google_category, search_keyword, business_status,
        country, timezone, facebook_url, instagram_url,
        phone_e164, phone_type, carrier, maps_rank, in_local_pack, is_unclaimed,
        latitude, longitude, lat, lng, is_test, hours
      )
      VALUES (
        @business_name, @website, @maps_link, @phone, @address, @city, @category,
        @rating, @reviews_count, @reviews_json, @source, @status, @has_no_website, @website_status, @showcase_niche,
        @place_id, @google_category, @search_keyword, @business_status,
        @country, @timezone, @facebook_url, @instagram_url,
        @phone_e164, @phone_type, @carrier, @maps_rank, @in_local_pack, @is_unclaimed,
        @latitude, @longitude, @lat, @lng, @is_test, @hours
      )
    `);

    let insertedCount = 0;
    let upgradedCount = 0;
    const insertedLeads = [];

    const transaction = db.transaction((items) => {
      for (const item of items) {
        if (!item || !item.business_name) continue;

        // Step 4: Normalize phone to E.164 using lead's country (libphonenumber-js)
        if (!item.phone_e164 && item.phone) {
          item.phone_e164 = phoneService.normalizeNumber(item.phone, item.country || 'US');
        }

        // Step 2: Strict Deduplication Hierarchy
        // 1. place_id first
        let existing = null;
        if (item.place_id && String(item.place_id).trim().length > 0) {
          existing = db.prepare('SELECT * FROM leads WHERE place_id = ?').get(String(item.place_id).trim());
        }

        // 2. phone_e164 second (or normalized phone digits >= 7)
        if (!existing && item.phone_e164 && String(item.phone_e164).trim().length > 0) {
          existing = db.prepare('SELECT * FROM leads WHERE phone_e164 = ?').get(String(item.phone_e164).trim());
        }
        if (!existing && item.phone) {
          const cleanPhone = String(item.phone).replace(/\D/g, '');
          if (cleanPhone.length >= 7) {
            existing = db.prepare(`
              SELECT * FROM leads 
              WHERE phone IS NOT NULL 
                AND replace(replace(replace(replace(replace(phone, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '') LIKE ?
            `).get(`%${cleanPhone.slice(-10)}`);
          }
        }

        // 3. name + city third (both required and non-empty!)
        if (!existing && item.business_name && item.city && String(item.city).trim().length > 0) {
          existing = db.prepare(`
            SELECT * FROM leads 
            WHERE lower(TRIM(business_name)) = lower(TRIM(?))
              AND lower(TRIM(city)) = lower(TRIM(?))
          `).get(item.business_name, item.city);
        }

        // 4. Fallback: exact maps_link or exact non-social website
        if (!existing && item.maps_link && String(item.maps_link).trim().length > 5) {
          existing = db.prepare('SELECT * FROM leads WHERE maps_link = ?').get(String(item.maps_link).trim());
        }
        if (!existing && item.website && String(item.website).trim().length > 5) {
          if (!isSocialOrAggregator(item.website)) {
            existing = db.prepare('SELECT * FROM leads WHERE website = ?').get(item.website.trim());
          }
        }

        // Dedicated social URLs extraction
        let fb = item.facebook_url || null;
        let ig = item.instagram_url || null;
        if (item.website) {
          const extracted = extractSocialUrls(item.website);
          if (!fb && extracted.facebook_url) fb = extracted.facebook_url;
          if (!ig && extracted.instagram_url) ig = extracted.instagram_url;
        }
        if (item.social_profiles) {
          try {
            const sp = typeof item.social_profiles === 'string' ? JSON.parse(item.social_profiles) : item.social_profiles;
            if (!fb && sp.facebook) fb = sp.facebook;
            if (!ig && sp.instagram) ig = sp.instagram;
          } catch (e) {}
        }

        if (!existing) {
          const classification = classifyWebsiteUrl(item.website);
          const isSocialOrNone = classification.isNoWebsite;

          const payload = {
            business_name: item.business_name,
            website: item.website || null,
            maps_link: item.maps_link || null,
            phone: item.phone || null,
            address: item.address || null,
            city: item.city || null,
            category: item.category || 'General',
            rating: item.rating !== undefined ? item.rating : 0,
            reviews_count: item.reviews_count !== undefined ? item.reviews_count : 0,
            reviews_json: item.reviews_json ? (typeof item.reviews_json === 'string' ? item.reviews_json : JSON.stringify(item.reviews_json)) : null,
            source: item.source || 'manual',
            status: normalizeStage(item.status || STAGES.NEW),
            has_no_website: isSocialOrNone ? (item.has_no_website !== undefined ? item.has_no_website : 1) : 0,
            website_status: !isSocialOrNone 
              ? (item.website_status && item.website_status !== 'no_website' ? item.website_status : 'active')
              : (item.website_status || (!item.website ? 'no_website' : (classification.type === 'directory_listing' ? 'directory_only' : 'social_only'))),
            showcase_niche: isSocialOrNone ? (item.showcase_niche || null) : null,
            place_id: item.place_id || null,
            google_category: item.google_category || null,
            search_keyword: item.search_keyword || null,
            business_status: item.business_status || 'OPERATIONAL',
            country: item.country || null,
            timezone: item.timezone || null,
            facebook_url: fb,
            instagram_url: ig,
            phone_e164: item.phone_e164 || null,
            phone_type: item.phone_type || 'unknown',
            carrier: item.carrier || null,
            maps_rank: item.maps_rank !== undefined ? item.maps_rank : null,
            in_local_pack: item.in_local_pack !== undefined ? item.in_local_pack : 0,
            is_unclaimed: item.is_unclaimed !== undefined ? item.is_unclaimed : 0,
            latitude: item.latitude !== undefined && item.latitude !== null ? item.latitude : (item.lat !== undefined && item.lat !== null ? item.lat : null),
            longitude: item.longitude !== undefined && item.longitude !== null ? item.longitude : (item.lng !== undefined && item.lng !== null ? item.lng : null),
            lat: item.lat !== undefined && item.lat !== null ? item.lat : (item.latitude !== undefined && item.latitude !== null ? item.latitude : null),
            lng: item.lng !== undefined && item.lng !== null ? item.lng : (item.longitude !== undefined && item.longitude !== null ? item.longitude : null),
            is_test: item.is_test ? 1 : 0,
            hours: item.hours || null
          };
          const info = insertStmt.run(payload);
          insertedCount++;
          insertedLeads.push({ id: info.lastInsertRowid, ...payload });
        } else {
          // Duplicate detected across multiple scrapers: Smart Authenticity Merge!
          const incomingScore = Lead.scoreLead(item);
          const existingScore = Lead.scoreLead(existing);

          const mergedWeb = item.website || existing.website;
          const mergedIsSocial = !mergedWeb || isSocialOrAggregator(mergedWeb);

          const mergedFields = {
            business_name: (item.business_name && item.business_name.length > (existing.business_name || '').length) ? item.business_name : existing.business_name,
            website: mergedWeb || null,
            phone: item.phone || existing.phone,
            address: item.address || existing.address,
            city: item.city || existing.city,
            category: (item.category && item.category !== 'General') ? item.category : existing.category,
            rating: (item.rating && item.rating > (existing.rating || 0)) ? item.rating : existing.rating,
            reviews_count: (item.reviews_count && item.reviews_count > (existing.reviews_count || 0)) ? item.reviews_count : existing.reviews_count,
            reviews_json: item.reviews_json || existing.reviews_json || null,
            maps_link: item.maps_link || existing.maps_link,
            hours: item.hours || existing.hours || null,
            has_no_website: mergedIsSocial ? (item.has_no_website !== undefined ? item.has_no_website : existing.has_no_website) : 0,
            website_status: !mergedIsSocial
              ? (item.website_status && item.website_status !== 'no_website' ? item.website_status : (existing.website_status && existing.website_status !== 'no_website' ? existing.website_status : 'active'))
              : (item.website_status || existing.website_status || 'no_website'),
            showcase_niche: mergedIsSocial ? (item.showcase_niche || existing.showcase_niche) : null,
            place_id: item.place_id || existing.place_id || null,
            google_category: item.google_category || existing.google_category || null,
            search_keyword: item.search_keyword || existing.search_keyword || null,
            business_status: item.business_status || existing.business_status || 'OPERATIONAL',
            country: item.country || existing.country || null,
            timezone: item.timezone || existing.timezone || null,
            facebook_url: fb || existing.facebook_url || null,
            instagram_url: ig || existing.instagram_url || null,
            phone_e164: item.phone_e164 || existing.phone_e164 || null,
            phone_type: (item.phone_type && item.phone_type !== 'unknown') ? item.phone_type : (existing.phone_type || 'unknown'),
            carrier: item.carrier || existing.carrier || null,
            maps_rank: item.maps_rank || existing.maps_rank || null,
            in_local_pack: item.in_local_pack !== undefined ? item.in_local_pack : (existing.in_local_pack || 0),
            is_unclaimed: item.is_unclaimed !== undefined ? item.is_unclaimed : (existing.is_unclaimed || 0),
            latitude: item.latitude || item.lat || existing.latitude || existing.lat || null,
            longitude: item.longitude || item.lng || existing.longitude || existing.lng || null,
            lat: item.lat || item.latitude || existing.lat || existing.latitude || null,
            lng: item.lng || item.longitude || existing.lng || existing.longitude || null
          };

          // If duplicate version has more authentic details or backfills missing fields, upgrade!
          if (incomingScore > existingScore || (!existing.phone && item.phone) || (!existing.address && item.address) || (!existing.place_id && item.place_id) || (!existing.reviews_json && item.reviews_json)) {
            const updatedRow = Lead.update(existing.id, mergedFields);
            upgradedCount++;
            insertedLeads.push(updatedRow || { id: existing.id, ...existing, ...mergedFields });
          } else {
            insertedLeads.push(existing);
          }
        }
      }
    });

    transaction(leads);
    return { count: insertedCount, upgraded: upgradedCount, leads: insertedLeads };
  }

  static update(id, fields = {}) {
    let {
      business_name, website, maps_link, phone, address, city, category, status,
      rating, reviews_count, reviews_json,
      has_no_website, no_website_verified, website_status, showcase_niche,
      phone_type, carrier, phone_e164, deal_value, sequence_step,
      place_id, google_category, search_keyword, business_status,
      country, timezone, facebook_url, instagram_url,
      maps_rank, in_local_pack, is_unclaimed,
      latitude, longitude, lat, lng,
      social_profiles, social_evidence, osint_evidence, notes, tags, is_interested, hours, opted_out
    } = fields;

    if (status !== undefined && status !== null) {
      status = normalizeStage(status);
    }

    // Check if lead currently has or is receiving an authentic standalone website
    let currentWeb = website;
    if (currentWeb === undefined) {
      try {
        const existingRow = db.prepare('SELECT website FROM leads WHERE id = ?').get(id);
        currentWeb = existingRow ? existingRow.website : null;
      } catch (e) {}
    }

    const isSocialOrNone = !currentWeb || isSocialOrAggregator(currentWeb);

    if (!isSocialOrNone) {
      if (has_no_website === 1) has_no_website = 0;
      if (no_website_verified === 1 && website_status === 'no_website') no_website_verified = 0;
      if (website_status === 'no_website') website_status = 'active';
    }

    let fb = facebook_url;
    let ig = instagram_url;
    if (website) {
      const extracted = extractSocialUrls(website);
      if (!fb && extracted.facebook_url) fb = extracted.facebook_url;
      if (!ig && extracted.instagram_url) ig = extracted.instagram_url;
    }

    const finalLat = latitude !== undefined && latitude !== null ? latitude : (lat !== undefined && lat !== null ? lat : null);
    const finalLng = longitude !== undefined && longitude !== null ? longitude : (lng !== undefined && lng !== null ? lng : null);

    db.prepare(`
      UPDATE leads 
      SET business_name = COALESCE(?, business_name),
          website = COALESCE(?, website),
          maps_link = COALESCE(?, maps_link),
          phone = COALESCE(?, phone),
          address = COALESCE(?, address),
          city = COALESCE(?, city),
          category = COALESCE(?, category),
          status = COALESCE(?, status),
          rating = COALESCE(?, rating),
          reviews_count = COALESCE(?, reviews_count),
          reviews_json = COALESCE(?, reviews_json),
          has_no_website = COALESCE(?, has_no_website),
          no_website_verified = COALESCE(?, no_website_verified),
          website_status = COALESCE(?, website_status),
          showcase_niche = COALESCE(?, showcase_niche),
          phone_type = COALESCE(?, phone_type),
          carrier = COALESCE(?, carrier),
          phone_e164 = COALESCE(?, phone_e164),
          deal_value = COALESCE(?, deal_value),
          sequence_step = COALESCE(?, sequence_step),
          place_id = COALESCE(?, place_id),
          google_category = COALESCE(?, google_category),
          search_keyword = COALESCE(?, search_keyword),
          business_status = COALESCE(?, business_status),
          country = COALESCE(?, country),
          timezone = COALESCE(?, timezone),
          facebook_url = COALESCE(?, facebook_url),
          instagram_url = COALESCE(?, instagram_url),
          maps_rank = COALESCE(?, maps_rank),
          in_local_pack = COALESCE(?, in_local_pack),
          is_unclaimed = COALESCE(?, is_unclaimed),
          latitude = COALESCE(?, latitude),
          longitude = COALESCE(?, longitude),
          lat = COALESCE(?, lat),
          lng = COALESCE(?, lng),
          social_profiles = COALESCE(?, social_profiles),
          social_evidence = COALESCE(?, social_evidence),
          osint_evidence = COALESCE(?, osint_evidence),
          notes = COALESCE(?, notes),
          tags = COALESCE(?, tags),
          is_interested = COALESCE(?, is_interested),
          hours = COALESCE(?, hours),
          opted_out = COALESCE(?, opted_out),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      business_name, website, maps_link, phone, address, city, category, status,
      rating, reviews_count,
      reviews_json ? (typeof reviews_json === 'string' ? reviews_json : JSON.stringify(reviews_json)) : null,
      has_no_website, no_website_verified, website_status, showcase_niche,
      phone_type, carrier, phone_e164, deal_value, sequence_step,
      place_id, google_category, search_keyword, business_status,
      country, timezone, fb, ig,
      maps_rank !== undefined ? maps_rank : null,
      in_local_pack !== undefined ? in_local_pack : null,
      is_unclaimed !== undefined ? is_unclaimed : null,
      finalLat, finalLng, finalLat, finalLng,
      social_profiles ? (typeof social_profiles==='string'?social_profiles:JSON.stringify(social_profiles)):null,
      social_evidence ? (typeof social_evidence==='string'?social_evidence:JSON.stringify(social_evidence)):null,
      osint_evidence ? (typeof osint_evidence==='string'?osint_evidence:JSON.stringify(osint_evidence)):null,
      notes !== undefined ? notes : null,
      tags !== undefined ? (Array.isArray(tags) ? tags.join(',') : tags) : null,
      is_interested !== undefined && is_interested !== null ? (is_interested ? 1 : 0) : null,
      hours !== undefined ? hours : null,
      opted_out !== undefined && opted_out !== null ? (opted_out ? 1 : 0) : null,
      id
    );

    const normTags = tags !== undefined && tags !== null
      ? (Array.isArray(tags) ? tags : String(tags).split(',')).map(t => String(t).trim().toLowerCase()).filter(Boolean)
      : [];
    if (opted_out === 1 || opted_out === true || normTags.includes('do_not_contact') || normTags.includes('not_interested')) {
      db.prepare('UPDATE leads SET follow_up_at = NULL WHERE id = ?').run(id);
    } else if (normTags.includes('email_bounced')) {
      db.prepare("UPDATE leads SET follow_up_at = NULL WHERE id = ? AND (last_contact_channel = 'email' OR last_contact_channel IS NULL)").run(id);
    }

    return this.findById(id);
  }

  static markContacted(id, { days = 3, followUpDate = null, note = null, channel = null, touchStep = null } = {}) {
    const existing = db.prepare('SELECT status, contacted_at, sequence_step FROM leads WHERE id = ?').get(id);
    if (!existing) return null;

    const currentTouch = ((existing.status === 'new' || existing.status === 'contact_found') && !existing.contacted_at)
      ? 0
      : Math.max(0, parseInt(existing.sequence_step, 10) || 0);

    const parsedExplicit = touchStep !== null && touchStep !== undefined ? parseInt(touchStep, 10) : NaN;
    const hasExplicitTouch = Number.isFinite(parsedExplicit) && parsedExplicit > 0;
    const nextTouch = hasExplicitTouch
      ? Math.max(currentTouch, parsedExplicit)
      : Math.min(4, currentTouch + 1);

    let targetDate = followUpDate;
    if (!targetDate) {
      if (hasExplicitTouch && nextTouch >= 3) {
        targetDate = null;
      } else {
        const defaultDays = nextTouch === 1 ? 3 : 4;
        const d = new Date();
        d.setDate(d.getDate() + (parseInt(days, 10) || defaultDays));
        targetDate = d.toISOString().split('T')[0];
      }
    }

    const followUpSql = (hasExplicitTouch || followUpDate)
      ? `CASE WHEN status IN ('replied', 'won', 'lost') THEN NULL ELSE ? END`
      : `CASE WHEN status IN ('replied', 'won', 'lost') THEN NULL ELSE COALESCE(follow_up_at, ?) END`;

    db.prepare(`
      UPDATE leads
      SET status = CASE WHEN status IN ('new', 'contact_found') THEN 'messaged' ELSE status END,
          sequence_step = ?,
          contacted_at = CURRENT_TIMESTAMP,
          last_sequence_sent_at = CURRENT_TIMESTAMP,
          follow_up_at = ${followUpSql},
          follow_up_note = COALESCE(?, follow_up_note),
          last_contact_channel = COALESCE(?, last_contact_channel),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextTouch, targetDate, note, channel, id);

    this.addActivity(id, {
      type: channel || 'outreach',
      channel: channel || 'system',
      title: `Msg ${nextTouch} sent via ${channel || 'system'}`,
      details: note || (targetDate ? `Next follow-up scheduled for ${targetDate}` : 'Outreach sequence complete')
    });

    return this.findById(id);
  }

  static scheduleFollowUp(id, { followUpDate, note = null } = {}) {
    db.prepare(`
      UPDATE leads 
      SET follow_up_at = ?,
          follow_up_note = COALESCE(?, follow_up_note),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(followUpDate, note, id);

    return this.findById(id);
  }

  static clearFollowUp(id) {
    db.prepare(`
      UPDATE leads 
      SET follow_up_at = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(id);

    return this.findById(id);
  }

  static updateStatus(id, status) {
    db.prepare('UPDATE leads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(normalizeStage(status), id);
    return this.findById(id);
  }

  static updateStage(id, status, dealValue = null) {
    const norm = normalizeStage(status);
    const clearsFollowUp = norm === 'replied' || norm === 'won' || norm === 'lost';
    if (dealValue !== null && dealValue !== undefined) {
      db.prepare(
        clearsFollowUp
          ? 'UPDATE leads SET status = ?, deal_value = ?, follow_up_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
          : 'UPDATE leads SET status = ?, deal_value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).run(norm, dealValue, id);
    } else {
      db.prepare(
        clearsFollowUp
          ? 'UPDATE leads SET status = ?, follow_up_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
          : 'UPDATE leads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).run(norm, id);
    }
    const labelMap = {
      won: 'Marked as Won Client',
      replied: 'Marked as Replied',
      lost: 'Marked as Lost',
      messaged: 'Marked as Contacted',
      new: 'Reset to New'
    };
    this.addActivity(id, {
      type: 'stage_change',
      channel: 'system',
      title: labelMap[norm] || `Pipeline stage updated to ${norm}`,
      details: dealValue ? `Deal value set to $${dealValue}` : 'Stage updated'
    });
    return this.findById(id);
  }

  static getActivities(leadId) {
    try {
      return db.prepare('SELECT * FROM lead_activities WHERE lead_id = ? ORDER BY created_at DESC, id DESC').all(leadId);
    } catch (e) {
      return [];
    }
  }

  static getOutreachHistory({ days = 30, channel = 'all', campaignId = 'all' } = {}) {
    const pad2 = (n) => String(n).padStart(2, '0');
    const localDateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const todayDate = new Date();
    const todayStr = localDateKey(todayDate);

    const parsedDays = parseInt(days, 10);
    const windowDays = Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 0; // 0 = all time

    const rows = db.prepare(`
      SELECT
        la.id,
        la.lead_id,
        la.type,
        la.channel,
        la.title,
        la.details,
        la.created_at,
        date(la.created_at, 'localtime') as local_day,
        l.business_name,
        l.city,
        l.category,
        l.campaign_id,
        l.status as current_lead_status,
        c.name as campaign_name
      FROM lead_activities la
      LEFT JOIN leads l ON l.id = la.lead_id
      LEFT JOIN campaigns c ON c.id = l.campaign_id
      WHERE (l.is_test = 0 OR l.is_test IS NULL)
      ORDER BY la.created_at DESC, la.id DESC
    `).all();

    const OUTREACH_TYPES = new Set([
      'whatsapp', 'email', 'instagram', 'facebook', 'linkedin', 'phone', 'outreach', 'sequence'
    ]);

    const normalizeChannel = (r) => {
      const ch = String(r.channel || r.type || '').toLowerCase().trim();
      if (['whatsapp', 'email', 'instagram', 'facebook', 'linkedin', 'phone'].includes(ch)) return ch;
      const title = String(r.title || '').toLowerCase();
      if (title.includes('whatsapp')) return 'whatsapp';
      if (title.includes('email')) return 'email';
      if (title.includes('instagram')) return 'instagram';
      if (title.includes('facebook')) return 'facebook';
      if (title.includes('linkedin')) return 'linkedin';
      if (title.includes('phone')) return 'phone';
      return 'other';
    };

    const isOutreachRow = (r) => OUTREACH_TYPES.has(String(r.type || '').toLowerCase().trim());
    const isRepliedRow = (r) => r.type === 'stage_change' && String(r.title || '').toLowerCase().includes('replied');
    const isWonRow = (r) => r.type === 'stage_change' && String(r.title || '').toLowerCase().includes('won');

    const matchesFilters = (r) => {
      if (channel && channel !== 'all') {
        if (normalizeChannel(r) !== String(channel).toLowerCase()) return false;
      }
      if (campaignId && campaignId !== 'all') {
        if (campaignId === 'unassigned') {
          if (r.campaign_id) return false;
        } else if (String(r.campaign_id || '') !== String(campaignId)) {
          return false;
        }
      }
      return true;
    };

    // Global all-time outreach rows (unfiltered by window, filtered by channel/campaign)
    const allOutreach = rows.filter(r => isOutreachRow(r) && matchesFilters(r));
    const allStageMilestones = rows.filter(r => (isRepliedRow(r) || isWonRow(r)) && matchesFilters(r));

    const cutoff7 = new Date(todayDate);
    cutoff7.setDate(cutoff7.getDate() - 6);
    const cutoff7Str = localDateKey(cutoff7);

    const cutoff30 = new Date(todayDate);
    cutoff30.setDate(cutoff30.getDate() - 29);
    const cutoff30Str = localDateKey(cutoff30);

    const windowCutoffStr = windowDays > 0
      ? (() => {
          const d = new Date(todayDate);
          d.setDate(d.getDate() - (windowDays - 1));
          return localDateKey(d);
        })()
      : null;

    // Group by local_day
    const dayMap = new Map();
    const ensureDay = (day) => {
      if (!dayMap.has(day)) {
        dayMap.set(day, {
          date: day,
          totalSent: 0,
          leadIds: new Set(),
          repliedLeadIds: new Set(),
          wonLeadIds: new Set(),
          byChannel: { whatsapp: 0, email: 0, instagram: 0, facebook: 0, linkedin: 0, phone: 0, other: 0 },
          campaignMap: new Map(),
          entries: []
        });
      }
      return dayMap.get(day);
    };

    let todayTotal = 0;
    let weekTotal = 0;
    let monthTotal = 0;
    const activeDaySet = new Set();

    for (const r of allOutreach) {
      const day = r.local_day || todayStr;
      activeDaySet.add(day);
      if (day === todayStr) todayTotal++;
      if (day >= cutoff7Str) weekTotal++;
      if (day >= cutoff30Str) monthTotal++;

      const ch = normalizeChannel(r);
      const bucket = ensureDay(day);
      bucket.totalSent++;
      if (r.lead_id) bucket.leadIds.add(r.lead_id);
      bucket.byChannel[ch] = (bucket.byChannel[ch] || 0) + 1;

      const campKey = r.campaign_id ? String(r.campaign_id) : 'unassigned';
      const campName = r.campaign_name || 'Unassigned';
      if (!bucket.campaignMap.has(campKey)) {
        bucket.campaignMap.set(campKey, {
          campaign_id: r.campaign_id || null,
          campaign_name: campName,
          count: 0,
          channels: {}
        });
      }
      const cStat = bucket.campaignMap.get(campKey);
      cStat.count++;
      cStat.channels[ch] = (cStat.channels[ch] || 0) + 1;

      bucket.entries.push({
        id: r.id,
        lead_id: r.lead_id,
        business_name: r.business_name || `Lead #${r.lead_id}`,
        city: r.city || '',
        category: r.category || '',
        channel: ch,
        title: r.title || `Outreach via ${ch}`,
        details: r.details || '',
        campaign_id: r.campaign_id || null,
        campaign_name: campName,
        created_at: r.created_at
      });
    }

    for (const r of allStageMilestones) {
      const day = r.local_day || todayStr;
      if (!dayMap.has(day) && day !== todayStr) continue;
      const bucket = ensureDay(day);
      const currentStatus = String(r.current_lead_status || '').toLowerCase();
      if (isRepliedRow(r) && (currentStatus === 'replied' || currentStatus === 'won') && r.lead_id) {
        bucket.repliedLeadIds.add(r.lead_id);
      }
      if (isWonRow(r) && currentStatus === 'won' && r.lead_id) {
        bucket.wonLeadIds.add(r.lead_id);
      }
    }

    // Calculate consecutive-day streak ending today (or yesterday if none sent yet today)
    let streakDays = 0;
    const cursor = new Date(todayDate);
    if (!activeDaySet.has(todayStr)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDaySet.has(localDateKey(cursor))) {
      streakDays++;
      cursor.setDate(cursor.getDate() - 1);
    }

    const formatBucket = (b) => ({
      date: b.date,
      totalSent: b.totalSent,
      uniqueLeads: b.leadIds.size,
      repliedCount: b.repliedLeadIds.size,
      wonCount: b.wonLeadIds.size,
      byChannel: b.byChannel,
      byCampaign: Array.from(b.campaignMap.values()).sort((a, x) => x.count - a.count),
      entries: b.entries
    });

    const todayBucket = dayMap.has(todayStr)
      ? formatBucket(dayMap.get(todayStr))
      : {
          date: todayStr,
          totalSent: 0,
          uniqueLeads: 0,
          repliedCount: 0,
          wonCount: 0,
          byChannel: { whatsapp: 0, email: 0, instagram: 0, facebook: 0, linkedin: 0, phone: 0, other: 0 },
          byCampaign: [],
          entries: []
        };

    // 14-day chart series (oldest -> newest)
    const chartDays = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(todayDate);
      d.setDate(d.getDate() - i);
      const key = localDateKey(d);
      const b = dayMap.get(key);
      chartDays.push({
        date: key,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        totalSent: b ? b.totalSent : 0,
        byChannel: b ? b.byChannel : { whatsapp: 0, email: 0, instagram: 0, facebook: 0, linkedin: 0, phone: 0, other: 0 }
      });
    }

    // Daily history list within window (newest first, only days with outreach)
    const dailyHistory = Array.from(dayMap.values())
      .filter(b => b.totalSent > 0 && (!windowCutoffStr || b.date >= windowCutoffStr))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map(formatBucket);

    // Campaigns list for filter dropdown
    let campaignsList = [];
    try {
      campaignsList = db.prepare('SELECT id, name, niche, location FROM campaigns ORDER BY id DESC').all();
    } catch {}

    return {
      today: todayBucket,
      summary: {
        todayTotal,
        weekTotal,
        monthTotal,
        allTimeTotal: allOutreach.length,
        streakDays
      },
      chartDays,
      dailyHistory,
      campaigns: campaignsList
    };
  }

  static getAllActivities({ limit = 100, channel = null, search = '' } = {}) {
    try {
      let sql = `
        SELECT la.*, l.name as lead_name, l.phone as lead_phone, l.city as lead_city, l.stage as lead_stage
        FROM lead_activities la
        JOIN leads l ON la.lead_id = l.id
      `;
      const params = [];
      const conditions = [];
      if (channel && channel !== 'all') {
        conditions.push('la.channel = ?');
        params.push(channel);
      }
      if (search && search.trim()) {
        conditions.push('(la.title LIKE ? OR la.details LIKE ? OR l.name LIKE ?)');
        const s = `%${search.trim()}%`;
        params.push(s, s, s);
      }
      if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(' AND ')}`;
      }
      sql += ` ORDER BY la.created_at DESC, la.id DESC LIMIT ?`;
      params.push(parseInt(limit, 10) || 100);
      return db.prepare(sql).all(...params);
    } catch (e) {
      return [];
    }
  }

  static addActivity(leadId, { type = 'note', channel = 'system', title, details = '' }) {
    try {
      db.prepare(`
        INSERT INTO lead_activities (lead_id, type, channel, title, details, created_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `).run(leadId, type, channel, title, details);
      return this.getActivities(leadId);
    } catch (e) {
      return [];
    }
  }

  static advanceSequenceStep(id, { step = 1, channel = 'whatsapp', followUpDays = 3, note = null } = {}) {
    const nextStep = parseInt(step, 10) || 1;
    const d = new Date();
    d.setDate(d.getDate() + (parseInt(followUpDays, 10) || 3));
    const nextFollowUp = d.toISOString().split('T')[0];

    db.prepare(`
      UPDATE leads 
      SET sequence_step = ?,
          last_sequence_sent_at = CURRENT_TIMESTAMP,
          follow_up_at = ?,
          follow_up_note = COALESCE(?, follow_up_note),
          last_contact_channel = COALESCE(?, last_contact_channel),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextStep, nextFollowUp, note || `Step ${nextStep} sent via ${channel}`, channel, id);

    this.addActivity(id, {
      type: 'sequence',
      channel,
      title: `Sequence Step ${nextStep} sent via ${channel}`,
      details: note || `Scheduled next touch on ${nextFollowUp}`
    });

    return this.findById(id);
  }

  static updateBatchStage(ids = [], status) {
    if (!Array.isArray(ids) || ids.length === 0) return { updated: 0 };
    const norm = normalizeStage(status);
    const placeholders = ids.map(() => '?').join(',');
    const stmt = db.prepare(`
      UPDATE leads
      SET status = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id IN (${placeholders})
    `);
    const info = stmt.run(norm, ...ids);

    for (const leadId of ids) {
      this.addActivity(leadId, {
        type: 'stage_change',
        channel: 'system',
        title: `Batch updated status to ${norm}`,
        details: 'Changed via Batch Operations'
      });
    }

    return { updated: info.changes };
  }

  static updateBatchInterested(ids = [], isInterested = true) {
    const cleanIds = Array.isArray(ids) ? ids.map(id => Number(id)).filter(Boolean) : [];
    if (cleanIds.length === 0) return { updated: 0, is_interested: Boolean(isInterested) };
    const val = isInterested ? 1 : 0;
    const placeholders = cleanIds.map(() => '?').join(',');
    const info = db.prepare(`UPDATE leads SET is_interested = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`).run(val, ...cleanIds);
    return { updated: info.changes || 0, is_interested: Boolean(isInterested) };
  }

  static updateSequence(id, step, sentAt = null, nextDate = null) {
    db.prepare(`
      UPDATE leads 
      SET sequence_step = ?,
          last_sequence_sent_at = COALESCE(?, last_sequence_sent_at),
          next_followup_date = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(step, sentAt, nextDate, id);
    return this.findById(id);
  }

  static getFollowupsDue() {
    return db.prepare(`
      SELECT l.*, c.email, c.contact_name
      FROM leads l
      LEFT JOIN contacts c ON l.id = c.lead_id
      WHERE (l.is_test = 0 OR l.is_test IS NULL)
        AND l.status = 'messaged'
        AND l.sequence_step < 4
        AND (l.next_followup_date IS NOT NULL AND datetime(l.next_followup_date) <= datetime('now'))
      ORDER BY l.next_followup_date ASC
    `).all();
  }

  static optOut(id) {
    db.prepare("UPDATE leads SET opted_out = 1, status = 'lost', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return this.findById(id);
  }

  static updatePhoneIntel(id, phoneE164, phoneType, carrier) {
    db.prepare(`
      UPDATE leads 
      SET phone_e164 = COALESCE(?, phone_e164),
          phone_type = COALESCE(?, phone_type),
          carrier = COALESCE(?, carrier),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(phoneE164, phoneType, carrier, id);
    return this.findById(id);
  }

  static delete(id) {
    return db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  }

  static purgeAll() {
    const deleteTransaction = db.transaction(() => {
      db.prepare('DELETE FROM contacts').run();
      db.prepare('DELETE FROM mockups').run();
      db.prepare('DELETE FROM outbox').run();
      db.prepare('DELETE FROM leads').run();
      try {
        db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('leads', 'contacts', 'mockups', 'outbox')").run();
      } catch (e) {}
    });
    deleteTransaction();
    return { success: true };
  }

  static getPipelineStats() {
    const totalLeads = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived'))").get().count;
    const stageNew = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'new' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const contactFound = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'contact_found' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const messaged = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'messaged' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const replied = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'replied' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const won = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'won' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const lost = db.prepare("SELECT COUNT(*) as count FROM leads WHERE status = 'lost' AND (is_test = 0 OR is_test IS NULL)").get().count;
    const decisionMakers = db.prepare("SELECT COUNT(*) as count FROM contacts c JOIN leads l ON c.lead_id = l.id WHERE c.email_type = 'decision_maker' AND (l.is_test = 0 OR l.is_test IS NULL)").get().count;
    const noWebsite = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND (has_no_website = 1 OR website IS NULL OR website = '' OR website_status IN ('no_website', 'social_only', 'directory_only'))").get().count;
    const withWebsites = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND (has_no_website = 0 OR has_no_website IS NULL) AND website IS NOT NULL AND website != '' AND (website_status IS NULL OR website_status NOT IN ('no_website', 'social_only', 'directory_only'))").get().count;
    
    // Website verification status breakdown
    const verifiedNoWebsite = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND (website_status IN ('no_website', 'social_only', 'directory_only') OR has_no_website = 1)").get().count;
    const verifiedHasWebsite = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND website_status IN ('has_website', 'active') AND (has_no_website = 0 OR has_no_website IS NULL)").get().count;
    const uncertainCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND website_status = 'uncertain'").get().count;

    // Contact Channel distribution (email vs whatsapp vs social media vs phone)
    const withEmail = db.prepare("SELECT COUNT(*) as count FROM leads l JOIN contacts c ON l.id = c.lead_id WHERE (l.is_test = 0 OR l.is_test IS NULL) AND c.email IS NOT NULL AND c.email != ''").get().count;
    const withWhatsApp = db.prepare("SELECT COUNT(*) as count FROM leads l JOIN contacts c ON l.id = c.lead_id WHERE (l.is_test = 0 OR l.is_test IS NULL) AND (c.email IS NULL OR c.email = '') AND c.whatsapp IS NOT NULL AND c.whatsapp != ''").get().count;
    const withSocial = db.prepare("SELECT COUNT(*) as count FROM leads l LEFT JOIN contacts c ON l.id = c.lead_id WHERE (l.is_test = 0 OR l.is_test IS NULL) AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND ((l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))").get().count;
    const withPhoneOnly = db.prepare("SELECT COUNT(*) as count FROM leads l LEFT JOIN contacts c ON l.id = c.lead_id WHERE (l.is_test = 0 OR l.is_test IS NULL) AND (c.email IS NULL OR c.email = '') AND (c.whatsapp IS NULL OR c.whatsapp = '') AND l.phone IS NOT NULL AND l.phone != ''").get().count;
    const socialInsteadOfEmail = db.prepare("SELECT COUNT(*) as count FROM leads l LEFT JOIN contacts c ON l.id = c.lead_id WHERE (l.is_test = 0 OR l.is_test IS NULL) AND (c.email IS NULL OR c.email = '') AND ((c.whatsapp IS NOT NULL AND c.whatsapp != '') OR (l.social_profiles IS NOT NULL AND l.social_profiles != '' AND l.social_profiles != '{}') OR (l.facebook_url IS NOT NULL AND l.facebook_url != '') OR (l.instagram_url IS NOT NULL AND l.instagram_url != '') OR (l.website LIKE '%facebook.com%' OR l.website LIKE '%instagram.com%' OR l.website LIKE '%linkedin.com%'))").get().count;

    const pipelineVal = db.prepare("SELECT COALESCE(SUM(deal_value), 0) as total FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived'))").get().total;
    const wonVal = db.prepare("SELECT COALESCE(SUM(deal_value), 0) as total FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND status = 'won'").get().total;
    const activeVal = db.prepare("SELECT COALESCE(SUM(deal_value), 0) as total FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND status IN ('messaged', 'replied')").get().total;

    const followUpsDue = db.prepare(`
      SELECT COUNT(*) as count FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) 
        AND (status IS NULL OR status NOT IN ('replied', 'won', 'lost', 'archived'))
        AND follow_up_at IS NOT NULL 
        AND date(follow_up_at) <= date('now', 'localtime')
    `).get().count;

    const followUpsOverdue = db.prepare(`
      SELECT COUNT(*) as count FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) 
        AND (status IS NULL OR status NOT IN ('replied', 'won', 'lost', 'archived'))
        AND follow_up_at IS NOT NULL 
        AND date(follow_up_at) < date('now', 'localtime')
    `).get().count;

    const goldCount = db.prepare(`
      SELECT COUNT(*) as count FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived'))
        AND (has_no_website = 1 OR website IS NULL OR website = '') 
        AND rating >= 4.5 AND reviews_count >= 10 AND phone IS NOT NULL
    `).get().count;

    // Dynamic collections autogenerated from distinct categories in database
    const dynamicCollections = db.prepare(`
      SELECT category, COUNT(*) as count 
      FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND category IS NOT NULL AND TRIM(category) != '' 
      GROUP BY category 
      ORDER BY count DESC, category ASC
    `).all();

    const collections = dynamicCollections.map(c => ({
      name: c.category,
      count: c.count
    }));

    // Dynamic countries breakdown
    const COUNTRY_NAMES = {
      US: 'United States',
      GB: 'United Kingdom',
      AU: 'Australia',
      CA: 'Canada',
      AE: 'United Arab Emirates'
    };

    const dynamicCountries = db.prepare(`
      SELECT country, COUNT(*) as count 
      FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND country IS NOT NULL AND TRIM(country) != '' 
      GROUP BY country 
      ORDER BY count DESC, country ASC
    `).all();

    const countries = dynamicCountries.map(c => ({
      code: c.country.toUpperCase(),
      name: COUNTRY_NAMES[c.country.toUpperCase()] || c.country.toUpperCase(),
      count: c.count
    }));

    const dynamicCities = db.prepare(`
      SELECT city, country, COUNT(*) as count 
      FROM leads 
      WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND city IS NOT NULL AND TRIM(city) != '' 
      GROUP BY city, country 
      ORDER BY count DESC, city ASC
    `).all();

    const cities = dynamicCities.map(c => ({
      name: c.city,
      country: c.country ? c.country.toUpperCase() : null,
      count: c.count
    }));

    const roofingCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND lower(category) LIKE '%roof%'").get().count;
    const plumbingCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND (lower(category) LIKE '%plumb%' OR lower(category) LIKE '%hvac%' OR lower(category) LIKE '%air%')").get().count;
    const restaurantCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND (lower(category) LIKE '%rest%' OR lower(category) LIKE '%cafe%')").get().count;
    const otherCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND lower(category) NOT LIKE '%roof%' AND lower(category) NOT LIKE '%plumb%' AND lower(category) NOT LIKE '%hvac%' AND lower(category) NOT LIKE '%rest%'").get().count;

    // Discovery signals: Local 3-Pack, Outside Local Pack, Unclaimed
    const inLocalPack = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND in_local_pack = 1").get().count;
    const outsideLocalPack = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND in_local_pack = 0 AND maps_rank > 3").get().count;
    const unclaimedListings = db.prepare("SELECT COUNT(*) as count FROM leads WHERE (is_test = 0 OR is_test IS NULL) AND (status IS NULL OR (status != 'lost' AND status != 'archived')) AND is_unclaimed = 1").get().count;

    return {
      totalLeads,
      new: stageNew,
      contact_found: contactFound,
      messaged,
      replied,
      won,
      lost,
      // Backward compatibility aliases
      discovered: stageNew,
      enriched: contactFound,
      pitched: messaged,
      sent: messaged,
      noWebsite,
      withWebsites,
      inLocalPack,
      outsideLocalPack,
      unclaimedListings,
      verifiedNoWebsite,
      verifiedHasWebsite,
      uncertainCount,
      withEmail,
      withWhatsApp,
      withSocial,
      withPhoneOnly,
      socialInsteadOfEmail,
      decisionMakers,
      followUpsDue,
      followUpsOverdue,
      goldLeads: goldCount,
      collections,
      countries,
      cities,
      niches: {
        roofing: roofingCount,
        plumbing: plumbingCount,
        restaurant: restaurantCount,
        other: otherCount
      },
      totalPipelineValue: pipelineVal,
      wonRevenue: wonVal,
      activeNegotiationValue: activeVal
    };
  }

  /**
   * Reset OSINT data, contacts, and verification status for all leads or a specific category
   */
  static resetOsint({ category } = {}) {
    if (category && category !== 'all') {
      const leads = db.prepare('SELECT id FROM leads WHERE lower(TRIM(category)) = lower(TRIM(?))').all(category);
      const leadIds = leads.map(l => l.id);
      if (leadIds.length > 0) {
        const placeholders = leadIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM contacts WHERE lead_id IN (${placeholders})`).run(...leadIds);
        db.prepare(`
          UPDATE leads 
          SET status = 'new',
              website_status = 'unknown',
              no_website_verified = 0,
              social_profiles = NULL,
              osint_evidence = NULL
          WHERE id IN (${placeholders})
        `).run(...leadIds);
        try {
          const cacheKeys = leadIds.map(id => `lead_${id}`);
          const cachePlaceholders = cacheKeys.map(() => '?').join(',');
          db.prepare(`DELETE FROM osint_cache WHERE cache_key IN (${cachePlaceholders})`).run(...cacheKeys);
        } catch (e) {}
      }
      return { count: leadIds.length };
    } else {
      db.prepare('DELETE FROM contacts').run();
      try {
        db.prepare('DELETE FROM osint_cache').run();
      } catch (e) {}
      const info = db.prepare(`
        UPDATE leads 
        SET status = 'new',
            website_status = 'unknown',
            no_website_verified = 0,
            social_profiles = NULL,
            osint_evidence = NULL
      `).run();
      return { count: info.changes };
    }
  }

  /**
   * Build a safe FTS5 prefix MATCH expression from arbitrary user input.
   * Wraps every alphanumeric token in double quotes so punctuation or FTS operators never throw.
   */
  static buildFtsMatchQuery(rawQuery) {
    const tokens = String(rawQuery || '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 1)
      .slice(0, 8);
    if (tokens.length === 0) return null;
    return tokens.map((t) => `"${t}"*`).join(' AND ');
  }

  /**
   * Fast full-text lead search powered by SQLite FTS5 with safe fallback to LIKE lookup().
   */
  static searchFts(rawQuery, limit = 25) {
    const q = String(rawQuery || '').trim();
    if (!q) return [];
    const cappedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const matchExpr = this.buildFtsMatchQuery(q);
    if (!matchExpr) return [];

    try {
      return db.prepare(`
        SELECT
          l.id, l.business_name, l.category, l.city, l.address,
          l.phone, l.phone_e164, l.website, l.has_no_website,
          l.rating, l.reviews_count, l.status, l.sequence_step,
          l.contacted_at, l.follow_up_at, l.last_contact_channel,
          l.preview_url, l.preview_opens, l.last_opened_at, l.business_id,
          l.campaign_id, l.tags, l.notes, l.is_interested,
          l.instagram_url, l.facebook_url, l.whatsapp_alias,
          camp.name AS campaign_name,
          (SELECT email FROM contacts WHERE lead_id = l.id AND email IS NOT NULL AND email != '' ORDER BY id ASC LIMIT 1) AS email,
          (SELECT whatsapp FROM contacts WHERE lead_id = l.id AND whatsapp IS NOT NULL AND whatsapp != '' ORDER BY id ASC LIMIT 1) AS whatsapp
        FROM leads_fts
        JOIN leads l ON l.id = leads_fts.rowid
        LEFT JOIN campaigns camp ON camp.id = l.campaign_id
        WHERE leads_fts MATCH ?
          AND COALESCE(l.is_test, 0) = 0
        ORDER BY bm25(leads_fts), l.id DESC
        LIMIT ?
      `).all(matchExpr, cappedLimit);
    } catch (_) {
      return this.lookup(q, Math.min(25, cappedLimit));
    }
  }

  /**
   * Smart Reply Lookup: finds leads by normalized phone digits (any format or last 6-10 digits),
   * email, social handle/URL, or business name across all campaigns.
   */
  static lookup(rawQuery, limit = 10) {
    const q = String(rawQuery || '').trim();
    if (!q) return [];
    const cappedLimit = Math.max(1, Math.min(25, parseInt(limit, 10) || 10));
    const digits = q.replace(/\D/g, '');
    const cleanText = q.replace(/^@/, '').trim().toLowerCase();
    const stripPhoneSql = (col) => `replace(replace(replace(replace(replace(replace(COALESCE(${col}, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), '.', '')`;

    const whereParts = [];
    const params = [];

    if (digits.length >= 6) {
      const tail = digits.slice(-Math.min(digits.length, 9));
      const digitLike = `%${tail}%`;
      whereParts.push(
        `${stripPhoneSql('l.phone')} LIKE ?`,
        `${stripPhoneSql('l.phone_e164')} LIKE ?`,
        `EXISTS (SELECT 1 FROM contacts c2 WHERE c2.lead_id = l.id AND ${stripPhoneSql('c2.whatsapp')} LIKE ?)`
      );
      params.push(digitLike, digitLike, digitLike);
    }

    if (cleanText.length >= 2) {
      const textLike = `%${cleanText}%`;
      whereParts.push(
        `LOWER(COALESCE(l.whatsapp_alias, '')) = ?`,
        `LOWER(COALESCE(l.business_id, '')) = ?`,
        `LOWER(COALESCE(l.business_name, '')) LIKE ?`,
        `LOWER(COALESCE(l.whatsapp_alias, '')) LIKE ?`,
        `LOWER(COALESCE(l.instagram_url, '')) LIKE ?`,
        `LOWER(COALESCE(l.facebook_url, '')) LIKE ?`,
        `LOWER(COALESCE(l.social_profiles, '')) LIKE ?`,
        `LOWER(COALESCE(l.city, '')) LIKE ?`,
        `EXISTS (SELECT 1 FROM contacts c3 WHERE c3.lead_id = l.id AND LOWER(COALESCE(c3.email, '')) LIKE ?)`
      );
      params.push(cleanText, cleanText, textLike, textLike, textLike, textLike, textLike, textLike, textLike);
    }

    if (whereParts.length === 0) return [];

    const sql = `
      SELECT
        l.id, l.business_name, l.category, l.city, l.address,
        l.phone, l.phone_e164, l.website, l.has_no_website,
        l.rating, l.reviews_count, l.status, l.sequence_step,
        l.contacted_at, l.follow_up_at, l.last_contact_channel,
        l.preview_url, l.preview_opens, l.last_opened_at, l.business_id,
        l.campaign_id, l.tags, l.notes, l.is_interested,
        l.instagram_url, l.facebook_url, l.whatsapp_alias,
        camp.name AS campaign_name,
        (SELECT email FROM contacts WHERE lead_id = l.id AND email IS NOT NULL AND email != '' ORDER BY id ASC LIMIT 1) AS email,
        (SELECT whatsapp FROM contacts WHERE lead_id = l.id AND whatsapp IS NOT NULL AND whatsapp != '' ORDER BY id ASC LIMIT 1) AS whatsapp
      FROM leads l
      LEFT JOIN campaigns camp ON camp.id = l.campaign_id
      WHERE COALESCE(l.is_test, 0) = 0
        AND (${whereParts.join(' OR ')})
      ORDER BY
        CASE WHEN LOWER(COALESCE(l.whatsapp_alias, '')) = ? THEN 0 ELSE 1 END,
        CASE WHEN LOWER(COALESCE(l.business_id, '')) = ? THEN 0 ELSE 1 END,
        CASE WHEN l.contacted_at IS NOT NULL THEN 0 ELSE 1 END,
        l.updated_at DESC,
        l.id DESC
      LIMIT ?
    `;

    return db.prepare(sql).all(...params, cleanText, cleanText, cappedLimit);
  }

  /**
   * Permanently bind a WhatsApp Web chat title/alias to a lead for instant 1ms lookup.
   */
  static bindWhatsAppAlias(id, alias) {
    const clean = String(alias || '').trim().slice(0, 140);
    if (!clean) return this.findById(id);
    db.prepare(`
      UPDATE leads
      SET whatsapp_alias = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(clean, id);
    return this.findById(id);
  }

  /**
   * Returns curated real-time WhatsApp work queues (Due Today, Hot Preview Opens, Active Replies).
   */
  static getWhatsAppQueue() {
    const baseSelect = `
      SELECT
        l.id, l.business_name, l.category, l.city, l.phone, l.phone_e164,
        l.rating, l.reviews_count, l.status, l.sequence_step,
        l.contacted_at, l.follow_up_at, l.last_contact_channel,
        l.preview_url, l.preview_opens, l.last_opened_at, l.business_id,
        l.campaign_id, l.notes, l.is_interested, l.whatsapp_alias,
        camp.name AS campaign_name,
        (SELECT whatsapp FROM contacts WHERE lead_id = l.id AND whatsapp IS NOT NULL AND whatsapp != '' ORDER BY id ASC LIMIT 1) AS whatsapp
      FROM leads l
      LEFT JOIN campaigns camp ON camp.id = l.campaign_id
      WHERE COALESCE(l.is_test, 0) = 0
    `;

    const dueToday = db.prepare(`
      ${baseSelect}
        AND l.follow_up_at IS NOT NULL
        AND date(l.follow_up_at) <= date('now', 'localtime')
        AND COALESCE(l.status, 'new') NOT IN ('won', 'lost', 'archived')
      ORDER BY date(l.follow_up_at) ASC, l.updated_at DESC
      LIMIT 40
    `).all();

    const hotOpens = db.prepare(`
      ${baseSelect}
        AND COALESCE(l.preview_opens, 0) > 0
        AND COALESCE(l.status, 'new') NOT IN ('won', 'lost', 'archived')
      ORDER BY COALESCE(l.preview_opens, 0) DESC, l.last_opened_at DESC, l.updated_at DESC
      LIMIT 40
    `).all();

    const recentReplied = db.prepare(`
      ${baseSelect}
        AND l.status = 'replied'
      ORDER BY l.updated_at DESC
      LIMIT 40
    `).all();

    return { dueToday, hotOpens, recentReplied };
  }

  /**
   * Detects outbound self-echoes, deleted message placeholders, or system notices
   * so they are never misclassified as incoming human WhatsApp replies.
   */
  static isSelfEchoOrSystemMessage(text, { fromMe = false, leadId = null, businessName = '' } = {}) {
    if (fromMe === true || fromMe === 1 || fromMe === 'true') {
      return { blocked: true, reason: 'from_me' };
    }
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return { blocked: false, reason: null };

    if (/^(?:you deleted this message|this message was deleted)$/i.test(clean)) {
      return { blocked: true, reason: 'deleted_message' };
    }

    const SELF_ECHO_RE = new RegExp([
      'your google profile in .+ has strong reviews',
      'i saw you have [\\d.]+★? in .+ with no website linked on google',
      'i was checking .+ listings and saw .+ doesn\'t have a website linked',
      'i built a (?:simple|quick|working|live|clean) (?:preview|sample|site)',
      'i put together a (?:quick|simple|cleaner|fresh) (?:preview|sample|website)',
      'i made a (?:simple|quick) (?:sample|preview) (?:site|page)',
      'i mocked up a (?:simpler|quick|improved)',
      'okay if i (?:drop|send|share) the link',
      'mind if i (?:send|share|drop) (?:over )?the link',
      'worth sending the link over',
      'here(?:\'s| is) the (?:sample|preview) (?:website|site|link) i (?:put together|made|built)',
      'thanks for getting back to me! here is the',
      'could you please forward this quick website preview',
      'closing the sample site for',
      'taking down the sample site',
      'site-preview\\.vercel\\.app'
    ].join('|'), 'i');

    if (SELF_ECHO_RE.test(clean)) {
      return { blocked: true, reason: 'pitch_echo' };
    }

    if (leadId) {
      try {
        const norm = clean.toLowerCase().slice(0, 60);
        if (norm.length >= 25) {
          const outgoingRows = db.prepare(`
            SELECT details FROM lead_activities
            WHERE lead_id = ? AND type = 'outreach' AND channel = 'whatsapp' AND details IS NOT NULL
            ORDER BY id DESC LIMIT 10
          `).all(leadId);
          for (const row of outgoingRows) {
            const outNorm = String(row.details || '').replace(/\s+/g, ' ').trim().toLowerCase();
            if (outNorm.length >= 25 && (outNorm.includes(norm.slice(0, 35)) || norm.includes(outNorm.slice(0, 35)))) {
              return { blocked: true, reason: 'matched_outgoing_activity' };
            }
          }
        }
      } catch (_) {}
    }

    // Also guard if the snippet starts with "Hi <BusinessName>, your Google profile" or "Hey <BusinessName>, I saw"
    if (businessName) {
      const shortBiz = String(businessName).split(/\s*[|\-:(]/)[0].trim();
      if (shortBiz.length >= 4) {
        const escaped = shortBiz.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`^(?:hi|hey|hello)(?:\\s+there)?\\s+${escaped}[,!]\\s+(?:your google profile|i (?:saw|came across|checked|looked at|made|built|put together|was checking))`, 'i').test(clean)) {
          return { blocked: true, reason: 'business_name_pitch_echo' };
        }
      }
    }

    return { blocked: false, reason: null };
  }

  /**
   * Real-time WhatsApp passive sync event (outgoing send or incoming reply) with 2-min deduplication.
   */
  static recordWhatsAppSyncEvent(id, { direction = 'outgoing', text = '', replyType = 'human', fromMe = false, followUpDays = 3, autoMarkReplied = true, chatAlias = '' } = {}) {
    const lead = this.findById(id);
    if (!lead) return null;

    if (chatAlias && !lead.whatsapp_alias) {
      try {
        db.prepare('UPDATE leads SET whatsapp_alias = ? WHERE id = ?').run(String(chatAlias).trim().slice(0, 140), id);
      } catch (_) {}
    }

    const snippet = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const dedupeType = direction === 'incoming' ? 'reply' : 'outreach';

    // Guard against outbound/self-echoed messages or deleted placeholders being saved as incoming replies
    if (direction === 'incoming') {
      const echoCheck = this.isSelfEchoOrSystemMessage(snippet, {
        fromMe,
        leadId: id,
        businessName: lead.business_name
      });
      if (echoCheck.blocked) {
        return {
          deduplicated: true,
          ignoredEcho: true,
          reason: echoCheck.reason,
          lead: this.findById(id),
          activities: this.getActivities(id)
        };
      }
    }

    // Check 2-minute deduplication window so the same WhatsApp bubble is never double-logged
    const recent = db.prepare(`
      SELECT id, details FROM lead_activities
      WHERE lead_id = ?
        AND type = ?
        AND channel = 'whatsapp'
        AND created_at >= datetime('now', '-2 minutes')
      ORDER BY id DESC
      LIMIT 5
    `).all(id, dedupeType);

    if (recent.some(r => snippet && String(r.details || '').includes(snippet.slice(0, 60)))) {
      return { deduplicated: true, lead: this.findById(id), activities: this.getActivities(id) };
    }

    if (direction === 'outgoing') {
      const keepStage = lead.status === 'replied' || lead.status === 'won';
      const hasBeenContacted = Boolean(lead.contacted_at || lead.last_sequence_sent_at) || ['messaged', 'contacted', 'replied', 'won'].includes(lead.status);
      const currentStep = hasBeenContacted ? Number(lead.sequence_step || 1) : 0;
      const nextStep = keepStage ? Number(lead.sequence_step || 1) : Math.min(4, currentStep + 1);
      const days = Math.max(1, Math.min(30, parseInt(followUpDays, 10) || 3));
      const nextStage = keepStage ? lead.status : 'messaged';

      db.prepare(`
        UPDATE leads
        SET status = ?,
            sequence_step = ?,
            contacted_at = COALESCE(contacted_at, CURRENT_TIMESTAMP),
            last_sequence_sent_at = CURRENT_TIMESTAMP,
            last_contact_channel = 'whatsapp',
            follow_up_at = CASE WHEN status IN ('won', 'lost', 'archived') THEN follow_up_at ELSE date('now', 'localtime', '+' || ? || ' days') END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(nextStage, nextStep, days, id);

      const title = keepStage
        ? 'WhatsApp reply sent'
        : `Msg ${nextStep} sent via whatsapp`;
      this.addActivity(id, {
        type: 'outreach',
        channel: 'whatsapp',
        title,
        details: snippet || 'Auto-synced from WhatsApp Web'
      });

      return { deduplicated: false, action: 'outgoing', step: nextStep, lead: this.findById(id), activities: this.getActivities(id) };
    }

    // Incoming WhatsApp message: filter out Meta AI notices and away/greeting auto-messages
    const isAutomatedNotice = /ai from meta|end-to-end encrypted|messages and calls are|thank you for (contacting|reaching out|messaging)|we will (get back|reply|respond) (to you )?as soon|currently away|out of office|auto[- ]?reply|automated message|outside (of )?(our )?business hours|please leave a message|you deleted this message|this message was deleted|chatting with .+ai assistant/i.test(snippet);
    const effectiveReplyType = (replyType === 'human' && !isAutomatedNotice) ? 'human' : 'auto';

    if (effectiveReplyType === 'human' && autoMarkReplied && lead.status !== 'won' && lead.status !== 'replied') {
      db.prepare(`
        UPDATE leads
        SET status = 'replied',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(id);
    }

    const title = effectiveReplyType === 'human' ? 'Incoming WhatsApp human reply' : 'WhatsApp auto-greeting received';
    this.addActivity(id, {
      type: 'reply',
      channel: 'whatsapp',
      title,
      details: snippet || 'Detected via Quarry Companion'
    });

    return { deduplicated: false, action: 'incoming', replyType: effectiveReplyType, lead: this.findById(id), activities: this.getActivities(id) };
  }
}

module.exports = Lead;
