const db = require('../db/database');

class Campaign {
  static getStatsMap() {
    const rows = db.prepare(`
      SELECT
        l.campaign_id,
        COUNT(*) AS total_leads,
        SUM(CASE WHEN l.has_no_website = 1 OR l.website IS NULL OR l.website = '' THEN 1 ELSE 0 END) AS no_website_leads,
        SUM(CASE WHEN EXISTS (SELECT 1 FROM contacts c WHERE c.lead_id = l.id AND c.email IS NOT NULL AND c.email != '') THEN 1 ELSE 0 END) AS emails_found,
        SUM(CASE WHEN l.preview_url IS NOT NULL AND l.preview_url != '' THEN 1 ELSE 0 END) AS preview_ready_leads,
        SUM(CASE WHEN l.status IN ('messaged', 'replied', 'won') THEN 1 ELSE 0 END) AS contacted_leads,
        SUM(CASE WHEN COALESCE(l.preview_opens, 0) > 0 THEN 1 ELSE 0 END) AS opened_leads,
        SUM(COALESCE(l.preview_opens, 0)) AS total_opens,
        SUM(CASE WHEN l.status = 'won' THEN 1 ELSE 0 END) AS won_leads,
        SUM(CASE
          WHEN l.status = 'messaged'
            AND COALESCE(l.opted_out, 0) = 0
            AND COALESCE(l.tags, '') NOT LIKE '%email_bounced%'
            AND l.follow_up_at IS NOT NULL
            AND substr(l.follow_up_at, 1, 10) <= date('now', 'localtime')
          THEN 1 ELSE 0 END) AS follow_up_due
      FROM leads l
      WHERE l.campaign_id IS NOT NULL AND COALESCE(l.is_test, 0) = 0
      GROUP BY l.campaign_id
    `).all();

    const map = {};
    for (const r of rows) {
      map[r.campaign_id] = {
        total_leads: r.total_leads || 0,
        no_website_leads: r.no_website_leads || 0,
        emails_found: r.emails_found || 0,
        preview_ready_leads: r.preview_ready_leads || 0,
        contacted_leads: r.contacted_leads || 0,
        opened_leads: r.opened_leads || 0,
        total_opens: r.total_opens || 0,
        won_leads: r.won_leads || 0,
        follow_up_due: r.follow_up_due || 0
      };
    }
    return map;
  }

  static emptyStats() {
    return {
      total_leads: 0,
      no_website_leads: 0,
      emails_found: 0,
      preview_ready_leads: 0,
      contacted_leads: 0,
      opened_leads: 0,
      total_opens: 0,
      won_leads: 0,
      follow_up_due: 0
    };
  }

  static list() {
    const rows = db.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC, id DESC').all();
    const statsMap = this.getStatsMap();
    return rows.map(c => ({
      ...c,
      stats: statsMap[c.id] || this.emptyStats()
    }));
  }

  static findById(id) {
    const row = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
    if (!row) return null;
    const statsMap = this.getStatsMap();
    return {
      ...row,
      stats: statsMap[row.id] || this.emptyStats()
    };
  }

  static create({ name, niche = '', location = '', channel = 'whatsapp', status = 'active', goal_count = 25, notes = '', target_date = null }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Campaign name is required');
    const cleanTargetDate = target_date ? String(target_date).slice(0, 10) : null;
    const info = db.prepare(`
      INSERT INTO campaigns (name, niche, location, channel, status, goal_count, notes, target_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cleanName,
      String(niche || '').trim(),
      String(location || '').trim(),
      String(channel || 'whatsapp').toLowerCase().trim(),
      String(status || 'active').toLowerCase().trim(),
      Math.max(1, parseInt(goal_count, 10) || 25),
      String(notes || ''),
      cleanTargetDate
    );
    return this.findById(info.lastInsertRowid);
  }

  static update(id, fields = {}) {
    const existing = this.findById(id);
    if (!existing) return null;
    const nextTargetDate = fields.target_date === undefined
      ? (existing.target_date || null)
      : (fields.target_date ? String(fields.target_date).slice(0, 10) : null);
    db.prepare(`
      UPDATE campaigns
      SET name = COALESCE(?, name),
          niche = COALESCE(?, niche),
          location = COALESCE(?, location),
          channel = COALESCE(?, channel),
          status = COALESCE(?, status),
          goal_count = COALESCE(?, goal_count),
          notes = COALESCE(?, notes),
          target_date = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fields.name !== undefined ? String(fields.name).trim() : null,
      fields.niche !== undefined ? String(fields.niche).trim() : null,
      fields.location !== undefined ? String(fields.location).trim() : null,
      fields.channel !== undefined ? String(fields.channel).toLowerCase().trim() : null,
      fields.status !== undefined ? String(fields.status).toLowerCase().trim() : null,
      fields.goal_count !== undefined ? Math.max(1, parseInt(fields.goal_count, 10) || 25) : null,
      fields.notes !== undefined ? String(fields.notes) : null,
      nextTargetDate,
      id
    );
    return this.findById(id);
  }

  static delete(id, { deleteLeads = false } = {}) {
    const runDelete = db.transaction(() => {
      let deletedLeadsCount = 0;
      if (deleteLeads) {
        try {
          db.prepare('DELETE FROM contacts WHERE lead_id IN (SELECT id FROM leads WHERE campaign_id = ?)').run(id);
        } catch (_) {}
        try {
          db.prepare('DELETE FROM website_audits WHERE lead_id IN (SELECT id FROM leads WHERE campaign_id = ?)').run(id);
        } catch (_) {}
        const leadDel = db.prepare('DELETE FROM leads WHERE campaign_id = ?').run(id);
        deletedLeadsCount = leadDel.changes || 0;
      } else {
        db.prepare('UPDATE leads SET campaign_id = NULL WHERE campaign_id = ?').run(id);
      }
      const info = db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
      return { deleted: info.changes > 0, deletedLeadsCount };
    });
    return runDelete();
  }

  static assignLeads(campaignId, leadIds = [], { onlyUnassigned = false } = {}) {
    const cleanIds = Array.isArray(leadIds) ? leadIds.map(id => Number(id)).filter(Boolean) : [];
    if (cleanIds.length === 0) return { assigned: 0 };
    const placeholders = cleanIds.map(() => '?').join(', ');
    const extraWhere = onlyUnassigned ? ' AND campaign_id IS NULL' : '';
    const info = db.prepare(`UPDATE leads SET campaign_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})${extraWhere}`).run(campaignId, ...cleanIds);
    if ((info.changes || 0) > 0) {
      db.prepare('UPDATE campaigns SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(campaignId);
    }
    return { assigned: info.changes || 0 };
  }

  static findMatchingCampaign(keyword = '', location = '') {
    const kwRaw = String(keyword || '').trim().toLowerCase();
    const kwStem = kwRaw.length > 4 && kwRaw.endsWith('s') && !kwRaw.endsWith('ss') ? kwRaw.slice(0, -1) : kwRaw;
    const cityToken = String(location || '').split(/,|\s+-\s*|\s*-\s+/)[0].trim().toLowerCase();
    if (!kwStem || !cityToken) return null;

    const rows = db.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC, id DESC').all();
    return rows.find(c => {
      const cNicheRaw = String(c.niche || '').trim().toLowerCase();
      const cNicheStem = cNicheRaw.length > 4 && cNicheRaw.endsWith('s') && !cNicheRaw.endsWith('ss') ? cNicheRaw.slice(0, -1) : cNicheRaw;
      const cCity = String(c.location || '').split(/,|\s+-\s*|\s*-\s+/)[0].trim().toLowerCase();
      const nicheMatch = cNicheStem && (cNicheStem === kwStem || cNicheStem.includes(kwStem) || kwStem.includes(cNicheStem));
      const cityMatch = cCity && cCity === cityToken;
      return nicheMatch && cityMatch;
    }) || null;
  }

  static autoAssignMatching(campaignId, { niche = '', location = '', limit = 500 } = {}) {
    const campaign = this.findById(campaignId);
    if (!campaign) throw new Error('Campaign not found');
    const kwRaw = String(niche || campaign.niche || '').trim().toLowerCase();
    const kw = kwRaw.length > 4 && kwRaw.endsWith('s') && !kwRaw.endsWith('ss') ? kwRaw.slice(0, -1) : kwRaw;
    const loc = String(location || campaign.location || '').split(/,|\s+-\s*|\s*-\s+/)[0].trim().toLowerCase();

    const conditions = ['COALESCE(is_test, 0) = 0'];
    const params = [];
    if (kw) {
      conditions.push("(LOWER(COALESCE(category, '')) LIKE ? OR LOWER(COALESCE(search_keyword, '')) LIKE ? OR LOWER(business_name) LIKE ?)");
      params.push(`%${kw}%`, `%${kw}%`, `%${kw}%`);
    }
    if (loc) {
      conditions.push("(LOWER(COALESCE(city, '')) LIKE ? OR LOWER(COALESCE(address, '')) LIKE ?)");
      params.push(`%${loc}%`, `%${loc}%`);
    }

    const rows = db.prepare(`
      SELECT id FROM leads
      WHERE ${conditions.join(' AND ')}
      ORDER BY id DESC
      LIMIT ?
    `).all(...params, Math.max(1, parseInt(limit, 10) || 500));

    return this.assignLeads(campaignId, rows.map(r => r.id));
  }

  static getLeads(campaignId) {
    return db.prepare(`
      SELECT l.*,
        (SELECT email FROM contacts WHERE lead_id = l.id AND email IS NOT NULL AND email != '' ORDER BY id ASC LIMIT 1) AS email,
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
      LEFT JOIN website_audits wa ON l.id = wa.lead_id
      WHERE l.campaign_id = ? AND COALESCE(l.is_test, 0) = 0
      ORDER BY l.id DESC
    `).all(campaignId);
  }

  static getTracking(campaignId) {
    const campaign = this.findById(campaignId);
    if (!campaign) return null;

    const pad2 = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const todayMs = Date.parse(`${todayStr}T00:00:00Z`);

    const OUTREACH_TYPES = new Set([
      'whatsapp', 'email', 'instagram', 'facebook', 'linkedin', 'phone', 'outreach', 'sequence'
    ]);
    const KNOWN_CHANNELS = ['email', 'whatsapp', 'instagram', 'facebook', 'linkedin', 'phone'];
    const SOCIAL_CHANNELS = new Set(['instagram', 'facebook', 'linkedin']);

    const normalizeChannel = (r) => {
      const ch = String(r.channel || r.type || '').toLowerCase().trim();
      if (KNOWN_CHANNELS.includes(ch)) return ch;
      const title = String(r.title || '').toLowerCase();
      if (title.includes('whatsapp')) return 'whatsapp';
      if (title.includes('email')) return 'email';
      if (title.includes('instagram')) return 'instagram';
      if (title.includes('facebook')) return 'facebook';
      if (title.includes('linkedin')) return 'linkedin';
      if (title.includes('phone')) return 'phone';
      return ch === 'system' ? 'system' : 'other';
    };

    const parseTags = (raw) => {
      if (!raw) return [];
      if (Array.isArray(raw)) return raw.map(t => String(t).trim().toLowerCase()).filter(Boolean);
      const s = String(raw).trim();
      if (!s) return [];
      if (s.startsWith('[')) {
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) return parsed.map(t => String(t).trim().toLowerCase()).filter(Boolean);
        } catch (_) {}
      }
      return s.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
    };

    const hasValidPreviewUrl = (url) => {
      const clean = String(url || '').trim();
      return /^https?:\/\//i.test(clean) && !/your-preview-site\.vercel\.app/i.test(clean);
    };

    const rawLeads = this.getLeads(campaignId);
    const leadMap = new Map();
    for (const l of rawLeads) {
      leadMap.set(l.id, l);
    }

    const activities = db.prepare(`
      SELECT
        la.id,
        la.lead_id,
        la.type,
        la.channel,
        la.title,
        la.details,
        la.created_at,
        date(la.created_at, 'localtime') AS local_day,
        l.business_name,
        l.city,
        l.status AS current_lead_status
      FROM lead_activities la
      INNER JOIN leads l ON l.id = la.lead_id
      WHERE l.campaign_id = ? AND COALESCE(l.is_test, 0) = 0
      ORDER BY la.created_at DESC, la.id DESC
    `).all(campaignId);

    const perLead = new Map();
    const ensureLeadAgg = (leadId) => {
      if (!perLead.has(leadId)) {
        perLead.set(leadId, {
          channelsSent: {},
          totalTouches: 0,
          firstContactedAt: null,
          lastContactedAt: null,
          lastChannel: null,
          lastActivity: null,
          lastReplyAt: null,
          replyCount: 0,
          bounceCount: 0
        });
      }
      return perLead.get(leadId);
    };

    const timelineMap = new Map();
    const totalMessagesByChannel = {
      email: 0,
      whatsapp: 0,
      instagram: 0,
      facebook: 0,
      linkedin: 0,
      phone: 0
    };

    for (const row of activities) {
      const ch = normalizeChannel(row);
      const t = String(row.type || '').toLowerCase().trim();
      const titleLower = String(row.title || '').toLowerCase();
      const isOutreach = OUTREACH_TYPES.has(t);
      const isReply = t === 'reply' || (t === 'stage_change' && titleLower.includes('replied'));
      const isBounce = titleLower.includes('bounced') || titleLower.includes('blocked before send');

      const agg = ensureLeadAgg(row.lead_id);
      if (!agg.lastActivity) {
        agg.lastActivity = {
          id: row.id,
          type: row.type,
          channel: ch,
          title: row.title || '',
          details: row.details || '',
          created_at: row.created_at
        };
      }
      if (isReply) {
        agg.replyCount++;
        if (!agg.lastReplyAt) agg.lastReplyAt = row.created_at;
      }
      if (isBounce) {
        agg.bounceCount++;
      }

      if (isOutreach && KNOWN_CHANNELS.includes(ch)) {
        agg.totalTouches++;
        totalMessagesByChannel[ch] = (totalMessagesByChannel[ch] || 0) + 1;
        if (!agg.channelsSent[ch]) {
          agg.channelsSent[ch] = { count: 0, lastAt: row.created_at };
        }
        agg.channelsSent[ch].count++;
        if (!agg.lastContactedAt) {
          agg.lastContactedAt = row.created_at;
          agg.lastChannel = ch;
        }
        agg.firstContactedAt = row.created_at;
      }

      const dayKey = row.local_day || todayStr;
      if (!timelineMap.has(dayKey)) {
        timelineMap.set(dayKey, {
          date: dayKey,
          totalEvents: 0,
          outreachCount: 0,
          replyCount: 0,
          bounceCount: 0,
          byChannel: { email: 0, whatsapp: 0, instagram: 0, facebook: 0, linkedin: 0, phone: 0, system: 0, other: 0 },
          entries: []
        });
      }
      const dayBucket = timelineMap.get(dayKey);
      dayBucket.totalEvents++;
      if (isOutreach) dayBucket.outreachCount++;
      if (isReply) dayBucket.replyCount++;
      if (isBounce) dayBucket.bounceCount++;
      dayBucket.byChannel[ch] = (dayBucket.byChannel[ch] || 0) + 1;
      dayBucket.entries.push({
        id: row.id,
        lead_id: row.lead_id,
        business_name: row.business_name || `Lead #${row.lead_id}`,
        city: row.city || '',
        type: row.type,
        channel: ch,
        title: row.title || '',
        details: row.details || '',
        created_at: row.created_at,
        current_lead_status: row.current_lead_status || 'new',
        isOutreach,
        isReply,
        isBounce
      });
    }

    const summary = {
      totalLeads: rawLeads.length,
      untouchedCount: 0,
      contactedCount: 0,
      repliedCount: 0,
      wonCount: 0,
      lostCount: 0,
      bouncedCount: 0,
      openedLeadsCount: 0,
      totalOpens: 0,
      sentWithoutPreviewCount: 0,
      missingPreviewTotal: 0,
      byChannel: {
        email: { leads: 0, messages: totalMessagesByChannel.email || 0 },
        whatsapp: { leads: 0, messages: totalMessagesByChannel.whatsapp || 0 },
        instagram: { leads: 0, messages: totalMessagesByChannel.instagram || 0 },
        facebook: { leads: 0, messages: totalMessagesByChannel.facebook || 0 },
        linkedin: { leads: 0, messages: totalMessagesByChannel.linkedin || 0 },
        phone: { leads: 0, messages: totalMessagesByChannel.phone || 0 },
        social: {
          leads: 0,
          messages:
            (totalMessagesByChannel.instagram || 0) +
            (totalMessagesByChannel.facebook || 0) +
            (totalMessagesByChannel.linkedin || 0)
        }
      },
      followUpBuckets: {
        overdue: 0,
        today: 0,
        d1: 0,
        d2: 0,
        d3: 0,
        d4plus: 0,
        none: 0
      }
    };

    const enrichedLeads = rawLeads.map(l => {
      const agg = perLead.get(l.id) || {
        channelsSent: {},
        totalTouches: 0,
        firstContactedAt: null,
        lastContactedAt: null,
        lastChannel: null,
        lastActivity: null,
        lastReplyAt: null,
        replyCount: 0,
        bounceCount: 0
      };

      // Backstop for legacy leads marked contacted before lead_activities logging existed
      const fallbackChannel = KNOWN_CHANNELS.includes(String(l.last_contact_channel || '').toLowerCase())
        ? String(l.last_contact_channel).toLowerCase()
        : null;
      if (agg.totalTouches === 0 && (l.contacted_at || ['messaged', 'replied', 'won'].includes(String(l.status || '').toLowerCase())) && fallbackChannel) {
        agg.channelsSent[fallbackChannel] = { count: Math.max(1, Number(l.sequence_step) || 1), lastAt: l.last_sequence_sent_at || l.contacted_at };
        agg.totalTouches = agg.channelsSent[fallbackChannel].count;
        agg.lastChannel = fallbackChannel;
        agg.lastContactedAt = l.last_sequence_sent_at || l.contacted_at;
        agg.firstContactedAt = l.contacted_at;
      }

      const tags = parseTags(l.tags);
      const isBounced = tags.includes('email_bounced');
      const isDnc = Boolean(l.opted_out) || tags.includes('do_not_contact') || tags.includes('not_interested');
      const rawStatus = String(l.status || 'new').toLowerCase().trim();
      const stage = (rawStatus === 'won' || rawStatus === 'closed' || rawStatus === 'client') ? 'won'
        : (rawStatus === 'replied' || rawStatus === 'negotiating') ? 'replied'
        : (rawStatus === 'lost' || rawStatus === 'archived') ? 'lost'
        : (rawStatus === 'messaged' || rawStatus === 'contacted' || rawStatus === 'follow_up') ? 'messaged'
        : 'new';

      const isWon = stage === 'won';
      const isReplied = stage === 'replied';
      const isLost = stage === 'lost' || isDnc;
      const isContacted = agg.totalTouches > 0 || Boolean(l.contacted_at) || stage !== 'new';
      const isUntouched = !isContacted;
      const opens = Number(l.preview_opens) || 0;
      const isOpened = opens > 0;
      const hasUniquePreview = hasValidPreviewUrl(l.preview_url);
      const sentWithoutPreview = isContacted && !hasUniquePreview && (Boolean(agg.channelsSent.email) || agg.totalTouches > 0);

      // Compute follow-up countdown against local YYYY-MM-DD
      let followUp = null;
      const followDate = l.follow_up_at ? String(l.follow_up_at).slice(0, 10) : '';
      if (stage === 'messaged' && !l.opted_out && !isBounced && /^\d{4}-\d{2}-\d{2}$/.test(followDate)) {
        const targetMs = Date.parse(`${followDate}T00:00:00Z`);
        if (Number.isFinite(targetMs) && Number.isFinite(todayMs)) {
          const daysRemaining = Math.round((targetMs - todayMs) / 86_400_000);
          const bucket = daysRemaining < 0 ? 'overdue'
            : daysRemaining === 0 ? 'today'
            : daysRemaining === 1 ? 'd1'
            : daysRemaining === 2 ? 'd2'
            : daysRemaining === 3 ? 'd3'
            : 'd4plus';
          followUp = { date: followDate, daysRemaining, bucket };
          summary.followUpBuckets[bucket]++;
        } else {
          summary.followUpBuckets.none++;
        }
      } else {
        summary.followUpBuckets.none++;
      }

      if (isUntouched) summary.untouchedCount++;
      else summary.contactedCount++;
      if (isReplied) summary.repliedCount++;
      if (isWon) summary.wonCount++;
      if (isLost) summary.lostCount++;
      if (isBounced) summary.bouncedCount++;
      if (isOpened) {
        summary.openedLeadsCount++;
        summary.totalOpens += opens;
      }
      if (!hasUniquePreview) summary.missingPreviewTotal++;
      if (sentWithoutPreview) summary.sentWithoutPreviewCount++;

      let hasSocialSent = false;
      for (const ch of Object.keys(agg.channelsSent)) {
        if (summary.byChannel[ch]) summary.byChannel[ch].leads++;
        if (SOCIAL_CHANNELS.has(ch)) hasSocialSent = true;
      }
      if (hasSocialSent) summary.byChannel.social.leads++;

      let socialProfiles = {};
      if (l.social_profiles) {
        try {
          socialProfiles = typeof l.social_profiles === 'string' ? JSON.parse(l.social_profiles) : l.social_profiles;
        } catch (_) {}
      }

      return {
        id: l.id,
        business_name: l.business_name,
        city: l.city || '',
        category: l.category || '',
        phone: l.phone || '',
        email: l.email || '',
        website: l.website || '',
        has_no_website: Boolean(l.has_no_website || !l.website),
        rating: l.rating,
        reviews_count: l.reviews_count,
        status: l.status || 'new',
        stage,
        sequence_step: Number(l.sequence_step) || 0,
        preview_url: l.preview_url || '',
        preview_opens: opens,
        last_opened_at: l.last_opened_at || null,
        instagram_url: l.instagram_url || socialProfiles.instagram || '',
        facebook_url: l.facebook_url || socialProfiles.facebook || '',
        linkedin_url: socialProfiles.linkedin || '',
        tags: l.tags || '',
        opted_out: Boolean(l.opted_out),
        contacted_at: l.contacted_at || agg.firstContactedAt || null,
        last_contact_channel: agg.lastChannel || fallbackChannel || null,
        follow_up_at: l.follow_up_at || null,
        follow_up_note: l.follow_up_note || '',
        channelsSent: agg.channelsSent,
        totalTouches: agg.totalTouches,
        lastContactedAt: agg.lastContactedAt || l.last_sequence_sent_at || l.contacted_at || null,
        lastActivity: agg.lastActivity,
        replyCount: agg.replyCount,
        bounceCount: agg.bounceCount,
        followUp,
        hasUniquePreview,
        sentWithoutPreview,
        isBounced,
        isDnc,
        isReplied,
        isWon,
        isLost,
        isOpened,
        isUntouched,
        isContacted
      };
    });

    const timelineDays = Array.from(timelineMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    return {
      campaign,
      today: todayStr,
      summary,
      leads: enrichedLeads,
      timelineDays
    };
  }
}

module.exports = Campaign;
