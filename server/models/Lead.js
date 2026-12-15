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
        json_extract(wa.audit_data, '$.signals.blocks_ai_search.status') AS sig_blocks_ai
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
      query += ' ORDER BY l.id DESC LIMIT ? OFFSET ?';
      params.push(parseInt(limit, 10) || 10000, parseInt(offset, 10) || 0);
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
    return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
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
        latitude, longitude, lat, lng, is_test
      )
      VALUES (
        @business_name, @website, @maps_link, @phone, @address, @city, @category,
        @rating, @reviews_count, @reviews_json, @source, @status, @has_no_website, @website_status, @showcase_niche,
        @place_id, @google_category, @search_keyword, @business_status,
        @country, @timezone, @facebook_url, @instagram_url,
        @phone_e164, @phone_type, @carrier, @maps_rank, @in_local_pack, @is_unclaimed,
        @latitude, @longitude, @lat, @lng, @is_test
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
            is_test: item.is_test ? 1 : 0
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
      social_profiles, social_evidence, osint_evidence, notes, tags, is_interested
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
      id
    );

    return this.findById(id);
  }

  static markContacted(id, { days = 3, followUpDate = null, note = null, channel = null } = {}) {
    let targetDate = followUpDate;
    if (!targetDate) {
      const d = new Date();
      d.setDate(d.getDate() + (parseInt(days, 10) || 3));
      targetDate = d.toISOString().split('T')[0];
    }

    db.prepare(`
      UPDATE leads 
      SET status = CASE WHEN status IN ('new', 'contact_found') THEN 'messaged' ELSE status END,
          contacted_at = CURRENT_TIMESTAMP,
          follow_up_at = COALESCE(follow_up_at, ?),
          follow_up_note = COALESCE(?, follow_up_note),
          last_contact_channel = COALESCE(?, last_contact_channel),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(targetDate, note, channel, id);

    this.addActivity(id, {
      type: channel || 'outreach',
      channel: channel || 'system',
      title: `Outreach recorded via ${channel || 'system'}`,
      details: note || `Scheduled follow-up reminder on ${targetDate}`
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
    if (dealValue !== null) {
      db.prepare('UPDATE leads SET status = ?, deal_value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(norm, dealValue, id);
    } else {
      db.prepare('UPDATE leads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(norm, id);
    }
    this.addActivity(id, {
      type: 'stage_change',
      channel: 'system',
      title: `Pipeline stage updated to ${norm}`,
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
}

module.exports = Lead;
