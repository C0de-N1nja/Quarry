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
        SUM(CASE WHEN l.follow_up_at IS NOT NULL AND l.follow_up_at <= date('now') AND l.status NOT IN ('won', 'lost') THEN 1 ELSE 0 END) AS follow_up_due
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

  static create({ name, niche = '', location = '', channel = 'whatsapp', status = 'active', goal_count = 25, notes = '' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Campaign name is required');
    const info = db.prepare(`
      INSERT INTO campaigns (name, niche, location, channel, status, goal_count, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      cleanName,
      String(niche || '').trim(),
      String(location || '').trim(),
      String(channel || 'whatsapp').toLowerCase().trim(),
      String(status || 'active').toLowerCase().trim(),
      Math.max(1, parseInt(goal_count, 10) || 25),
      String(notes || '')
    );
    return this.findById(info.lastInsertRowid);
  }

  static update(id, fields = {}) {
    const existing = this.findById(id);
    if (!existing) return null;
    db.prepare(`
      UPDATE campaigns
      SET name = COALESCE(?, name),
          niche = COALESCE(?, niche),
          location = COALESCE(?, location),
          channel = COALESCE(?, channel),
          status = COALESCE(?, status),
          goal_count = COALESCE(?, goal_count),
          notes = COALESCE(?, notes),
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
        json_extract(wa.audit_data, '$.signals.blocks_ai_search.status') AS sig_blocks_ai
      FROM leads l
      LEFT JOIN website_audits wa ON l.id = wa.lead_id
      WHERE l.campaign_id = ? AND COALESCE(l.is_test, 0) = 0
      ORDER BY l.id DESC
    `).all(campaignId);
  }
}

module.exports = Campaign;
