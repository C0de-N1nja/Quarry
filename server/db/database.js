const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'hunting.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

// Initialize database instance
const db = new Database(DB_PATH);
if (DB_PATH !== ':memory:') {
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -64000');
  db.pragma('mmap_size = 268435456');
}
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

// Execute base schema to create all tables
const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
db.exec(schemaSql);

// Drop deprecated audits table
try {
  db.exec('DROP TABLE IF EXISTS audits');
} catch (e) {}

// Apply column migrations for existing databases
const leadColumns = [
  'maps_link TEXT',
  'phone TEXT',
  'address TEXT',
  'city TEXT',
  'category TEXT',
  'rating REAL DEFAULT 0.0',
  'reviews_count INTEGER DEFAULT 0',
  'phone_type TEXT',
  'carrier TEXT',
  'phone_e164 TEXT',
  'opted_out INTEGER DEFAULT 0',
  "source TEXT DEFAULT 'crawler'",
  "status TEXT DEFAULT 'new'",
  'deal_value INTEGER DEFAULT NULL',
  'sequence_step INTEGER DEFAULT 1',
  'last_sequence_sent_at DATETIME',
  'next_followup_date DATETIME',
  'has_no_website INTEGER DEFAULT 0',
  'no_website_verified INTEGER DEFAULT 0',
  "website_status TEXT DEFAULT 'unknown'",
  'showcase_niche TEXT',
  'social_profiles TEXT',
  'osint_evidence TEXT',
  'place_id TEXT',
  'google_category TEXT',
  'search_keyword TEXT',
  'business_status TEXT',
  'country TEXT',
  'timezone TEXT',
  'facebook_url TEXT',
  'instagram_url TEXT',
  'maps_rank INTEGER',
  'in_local_pack INTEGER DEFAULT 0',
  'is_unclaimed INTEGER DEFAULT 0',
  'is_test INTEGER DEFAULT 0',
  'archived_reason TEXT',
  'latitude REAL',
  'longitude REAL',
  'lat REAL',
  'lng REAL',
  'audit_status TEXT',
  'audit_summary TEXT',
  'notes TEXT',
  'tags TEXT',
  'contacted_at DATETIME',
  'follow_up_at DATE',
  'follow_up_note TEXT',
  'last_contact_channel TEXT',
  'social_evidence TEXT',
  'business_id TEXT',
  'notion_page_id TEXT',
  'notion_page_url TEXT',
  'preview_url TEXT',
  'preview_opens INTEGER DEFAULT 0',
  'last_opened_at TEXT',
  'reviews_json TEXT',
  'campaign_id INTEGER',
  'is_interested INTEGER DEFAULT 0',
  'hours TEXT'
];

for (const col of leadColumns) {
  try { db.exec(`ALTER TABLE leads ADD COLUMN ${col}`); } catch (e) {}
}

// Migration: Recompute legacy has_no_website from website_status so uncertain/unknown rows are NULL
try {
  db.prepare(`UPDATE leads SET has_no_website = NULL WHERE (website_status IN ('uncertain', 'unknown') OR website_status IS NULL) AND has_no_website = 0`).run();
} catch (_) {}

const contactColumns = [
  'whatsapp TEXT',
  'avatar_url TEXT',
  'gravatar_data TEXT',
  'email_deliverability TEXT',
  'email_intel TEXT'
];

for (const col of contactColumns) {
  try { db.exec(`ALTER TABLE contacts ADD COLUMN ${col}`); } catch (e) {}
}

const runColumns = [
  'skipped_category INTEGER DEFAULT 0',
  'with_website_count INTEGER DEFAULT 0',
  'no_website_count INTEGER DEFAULT 0',
  'qualified_count INTEGER DEFAULT 0',
  'new_qualified_count INTEGER DEFAULT 0'
];

for (const col of runColumns) {
  try { db.exec(`ALTER TABLE runs ADD COLUMN ${col}`); } catch (e) {}
}

// Ensure unique index on place_id exists now that place_id is guaranteed to exist
try {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_place_id ON leads (place_id) WHERE place_id IS NOT NULL');
} catch (e) {}

try { db.exec("UPDATE leads SET is_test = 1 WHERE business_name LIKE '%test%' OR business_name LIKE '%mock%' OR source = 'test'"); } catch (e) {}

// Idempotent lead stage migration to unified pipeline stages
try {
  db.exec(`
    UPDATE leads SET status = 'new' WHERE status IN ('discovered', 'Discovered', 'New');
    UPDATE leads SET status = 'contact_found' WHERE status IN ('enriched', 'Enriched', 'contacts_found', 'Contacts Found');
    UPDATE leads SET status = 'messaged' WHERE status IN ('pitched', 'Pitched', 'outreached', 'Outreached', 'contacted', 'Contacted', 'sent', 'Sent');
    UPDATE leads SET status = 'replied' WHERE status IN ('in_discussion', 'In Discussion', 'Replied');
    UPDATE leads SET status = 'won' WHERE status = 'Won';
    UPDATE leads SET status = 'lost' WHERE status IN ('archived', 'Archived', 'Lost');
  `);
} catch (e) {}

db.exec(`
  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    niche TEXT DEFAULT '',
    location TEXT DEFAULT '',
    channel TEXT DEFAULT 'whatsapp',
    status TEXT DEFAULT 'active',
    goal_count INTEGER DEFAULT 25,
    notes TEXT DEFAULT '',
    target_date DATE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

try {
  db.exec(`ALTER TABLE campaigns ADD COLUMN target_date DATE`);
} catch (_) {
  // column already exists
}

db.exec(`
  CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword TEXT NOT NULL,
    location TEXT NOT NULL,
    requested_limit INTEGER DEFAULT 100,
    found INTEGER DEFAULT 0,
    inserted INTEGER DEFAULT 0,
    skipped_closed INTEGER DEFAULT 0,
    skipped_wrong_city INTEGER DEFAULT 0,
    skipped_category INTEGER DEFAULT 0,
    with_website_count INTEGER DEFAULT 0,
    no_website_count INTEGER DEFAULT 0,
    qualified_count INTEGER DEFAULT 0,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    duration_sec REAL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_runs_started_at ON runs (started_at);
`);

// Persistent Worldwide GPS Tile Coverage Memory (enables incremental city sweeps & pause/resume)
db.exec(`
  CREATE TABLE IF NOT EXISTS scan_tiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword_key TEXT NOT NULL,
    city_key TEXT NOT NULL,
    tile_label TEXT NOT NULL,
    tile_lat REAL NOT NULL,
    tile_lng REAL NOT NULL,
    radius_meters INTEGER NOT NULL,
    leads_found INTEGER DEFAULT 0,
    status TEXT DEFAULT 'completed',
    scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(keyword_key, city_key, tile_label)
  );
  CREATE INDEX IF NOT EXISTS idx_scan_tiles_lookup ON scan_tiles (keyword_key, city_key);
`);

// OSINT 14-Day Search & Verification Result Cache
db.exec(`
  CREATE TABLE IF NOT EXISTS osint_cache (
    cache_key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_osint_cache_expires ON osint_cache (expires_at);

  CREATE TABLE IF NOT EXISTS mx_cache (
    domain TEXT PRIMARY KEY,
    has_mx INTEGER,
    mx_records_json TEXT,
    checked_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS website_audits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL UNIQUE,
    url TEXT NOT NULL,
    performance_score INTEGER DEFAULT 0,
    accessibility_score INTEGER DEFAULT 0,
    seo_score INTEGER DEFAULT 0,
    security_score INTEGER DEFAULT 0,
    overall_score INTEGER DEFAULT 0,
    load_time_ms INTEGER DEFAULT 0,
    violations_count INTEGER DEFAULT 0,
    flaws_summary TEXT,
    audit_data TEXT NOT NULL,
    audited_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_website_audits_lead_id ON website_audits (lead_id);

  CREATE TABLE IF NOT EXISTS lead_activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    channel TEXT,
    title TEXT NOT NULL,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_lead_activities_lead_id ON lead_activities (lead_id);
  CREATE INDEX IF NOT EXISTS idx_lead_activities_created_at ON lead_activities (created_at);
`);

// Multi-Inbox Pool Table for 300+ Emails/Day Scale
db.exec(`
  CREATE TABLE IF NOT EXISTS smtp_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    host TEXT NOT NULL DEFAULT 'smtp.gmail.com',
    port INTEGER NOT NULL DEFAULT 465,
    secure INTEGER NOT NULL DEFAULT 1,
    user TEXT NOT NULL,
    pass TEXT NOT NULL,
    daily_limit INTEGER NOT NULL DEFAULT 50,
    sent_today INTEGER NOT NULL DEFAULT 0,
    last_sent_at DATETIME,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Idempotent column migrations for custom SMTP account metadata
try {
  const smtpCols = db.prepare('PRAGMA table_info(smtp_accounts)').all().map(c => c.name);
  if (!smtpCols.includes('from_email')) {
    db.exec("ALTER TABLE smtp_accounts ADD COLUMN from_email TEXT DEFAULT ''");
  }
  if (!smtpCols.includes('provider_preset')) {
    db.exec("ALTER TABLE smtp_accounts ADD COLUMN provider_preset TEXT DEFAULT 'custom'");
  }
} catch (_) {}

// Category 5: Gmail Spam Rescuer & Inbox Bridge
db.exec(`
  CREATE TABLE IF NOT EXISTS rescued_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER,
    sender_email TEXT NOT NULL,
    sender_name TEXT,
    subject TEXT,
    body_preview TEXT,
    folder_origin TEXT DEFAULT '[Gmail]/Spam',
    status TEXT DEFAULT 'rescued',
    sentiment TEXT DEFAULT 'neutral',
    message_id TEXT,
    received_at DATETIME,
    rescued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rescued_replies_lead_id ON rescued_replies (lead_id);
  CREATE INDEX IF NOT EXISTS idx_rescued_replies_sender ON rescued_replies (sender_email);
`);

// Declarative Custom Lead Source Recipes (zero eval, zero arbitrary code)
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    endpoint_template TEXT NOT NULL,
    method TEXT DEFAULT 'GET',
    headers_json TEXT DEFAULT '{}',
    list_path TEXT NOT NULL,
    field_map_json TEXT NOT NULL,
    countries_json TEXT DEFAULT '["*"]',
    niches_json TEXT DEFAULT '["*"]',
    source_sample_url TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Crash-safe persistent background job queue
db.exec(`
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    payload_json TEXT DEFAULT '{}',
    status TEXT DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    result_json TEXT DEFAULT NULL,
    error_message TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_jobs_status_id ON jobs (status, id);
`);

// Lightweight FTS5 full-text search index synced via triggers
try {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS leads_fts USING fts5(
      business_name, city, category, website, phone, address,
      content='leads', content_rowid='id'
    );
    CREATE TRIGGER IF NOT EXISTS leads_fts_ai AFTER INSERT ON leads BEGIN
      INSERT INTO leads_fts(rowid, business_name, city, category, website, phone, address)
      VALUES (new.id, new.business_name, new.city, new.category, new.website, new.phone, new.address);
    END;
    CREATE TRIGGER IF NOT EXISTS leads_fts_ad AFTER DELETE ON leads BEGIN
      INSERT INTO leads_fts(leads_fts, rowid, business_name, city, category, website, phone, address)
      VALUES ('delete', old.id, old.business_name, old.city, old.category, old.website, old.phone, old.address);
    END;
    CREATE TRIGGER IF NOT EXISTS leads_fts_au AFTER UPDATE OF business_name, city, category, website, phone, address ON leads BEGIN
      INSERT INTO leads_fts(leads_fts, rowid, business_name, city, category, website, phone, address)
      VALUES ('delete', old.id, old.business_name, old.city, old.category, old.website, old.phone, old.address);
      INSERT INTO leads_fts(rowid, business_name, city, category, website, phone, address)
      VALUES (new.id, new.business_name, new.city, new.category, new.website, new.phone, new.address);
    END;
  `);
  const docCount = db.prepare('SELECT COUNT(*) as count FROM leads_fts_docsize').get()?.count || 0;
  const leadsCount = db.prepare('SELECT COUNT(*) as count FROM leads').get()?.count || 0;
  if (docCount === 0 && leadsCount > 0) {
    db.exec("INSERT INTO leads_fts(leads_fts) VALUES('rebuild')");
  }
} catch (_) {}

// Seed default sales templates if empty
const countTemplates = db.prepare('SELECT COUNT(*) as count FROM templates').get();
if (countTemplates.count === 0) {
  const seedTemplate = db.prepare(`
    INSERT INTO templates (name, angle, subject_template, body_template, is_default)
    VALUES (@name, @angle, @subject_template, @body_template, @is_default)
  `);

  const defaultTemplates = [
    {
      name: 'Mobile Phone Experience (Simple)',
      angle: 'speed_mobile',
      subject_template: 'mobile idea for {{business_name}}',
      body_template: `Hi {{first_name}},

I came across {{business_name}} in {{city}} and checked your site on my phone. It takes a bit longer than usual to open and get to the phone button.

I put together a simpler sample page for {{business_name}} so people on phones can call or request a booking in one tap.

Okay if I send the link over?

Best,
{{my_name}}`,
      is_default: 1
    },
    {
      name: 'Easier Appointment Requests',
      angle: 'booking_leak',
      subject_template: 'quick booking idea for {{business_name}}',
      body_template: `Hi {{first_name}},

I came across {{business_name}} in {{city}} and noticed it takes a few extra steps for new customers to request an appointment on their phone.

I built a clean sample page that puts your phone button and simple request form right up front so nobody gives up and calls someone else.

Worth sending the link over?

Best,
{{my_name}}`,
      is_default: 1
    },
    {
      name: 'Refreshed Mobile Website',
      angle: 'tech_modernize',
      subject_template: 'quick page idea for {{business_name}}',
      body_template: `Hi {{first_name}},

I looked up {{business_name}} in {{city}} on my phone and noticed the page feels a little harder to read than it needs to be.

I put together a fresh sample page for {{business_name}} so you can see how a cleaner mobile layout looks. Your current website stays untouched unless you decide you want to use it.

Okay if I share the link?

Best,
{{my_name}}`,
      is_default: 1
    },
    {
      name: 'Simple Two-Thing Website Fix',
      angle: 'direct_audit',
      subject_template: '2 quick ideas for {{business_name}}',
      body_template: `Hi {{first_name}},

I will keep this short. While looking up {{business_name}} in {{city}} on my phone, I noticed two simple things that could be making it harder for customers to reach you:

1. {{flaw_bullet_1}}
2. {{flaw_bullet_2}}

I jotted down plain-English notes on how to clean those up, with no cost or pressure at all.

Would you like me to send them over?

Best,
{{my_name}}`,
      is_default: 1
    },
    {
      name: 'Sample Website Idea (Permission First)',
      angle: 'mockup_pitch',
      subject_template: 'quick page idea for {{business_name}}',
      body_template: `Hi {{first_name}},

I came across {{business_name}} in {{city}} and put together a simple sample website so people on phones can call, check your services, and request a booking in one tap.

If you like the look, I can swap in your real photos and hours and put it live for you. Nothing touches your current page unless you want it to.

Okay if I send the link over?

Best,
{{my_name}}`,
      is_default: 1
    }
  ];

  for (const t of defaultTemplates) {
    seedTemplate.run(t);
  }
} else {
  // Ensure the mockup_pitch template is seeded if missing
  const hasMockup = db.prepare('SELECT id FROM templates WHERE angle = ?').get('mockup_pitch');
  if (!hasMockup) {
    db.prepare(`
      INSERT INTO templates (name, angle, subject_template, body_template, is_default)
      VALUES (?, ?, ?, ?, 1)
    `).run(
      'Sample Website Idea (Permission First)',
      'mockup_pitch',
      'quick page idea for {{business_name}}',
      `Hi {{first_name}},

I came across {{business_name}} in {{city}} and put together a simple sample website so people on phones can call, check your services, and request a booking in one tap.

If you like the look, I can swap in your real photos and hours and put it live for you. Nothing touches your current page unless you want it to.

Okay if I send the link over?

Best,
{{my_name}}`
    );
  }

  // Ensure security_form_leak template is seeded if missing
  const hasSecurity = db.prepare('SELECT id FROM templates WHERE angle = ?').get('security_form_leak');
  if (!hasSecurity) {
    db.prepare(`
      INSERT INTO templates (name, angle, subject_template, body_template, is_default)
      VALUES (?, ?, ?, ?, 1)
    `).run(
      'Contact Form & Browser Warning Fix',
      'security_form_leak',
      'quick note on {{business_name}} contact page',
      `Hi {{first_name}},

I checked {{business_name}} in {{city}} on my phone and noticed a couple of small issues that can make customers hesitate before sending a message:

1. {{flaw_bullet_1}}
2. {{flaw_bullet_2}}

I put together a clean sample page showing an easy-to-use contact form and phone button that works smoothly on any phone.

Okay if I send the link over?

Best,
{{my_name}}`
    );
  }
}

// Seed default settings if empty
const countSettings = db.prepare('SELECT COUNT(*) as count FROM settings').get();
if (countSettings.count === 0) {
  const seedSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  const defaultSettings = [
    ['smtp_host', 'smtp.gmail.com'],
    ['smtp_port', '465'],
    ['smtp_secure', 'true'],
    ['smtp_user', ''],
    ['smtp_pass', ''],
    ['sender_name', ''],
    ['sender_email', ''],
    ['my_portfolio', ''],
    ['daily_send_limit', '30'],
    ['min_jitter_seconds', '45'],
    ['max_jitter_seconds', '90'],
    ['search_depth_default', '15'],
    ['spam_monitor_enabled', 'true'],
    ['spam_monitor_interval_mins', '5'],
    ['last_spam_scan_at', '']
  ];

  for (const [k, v] of defaultSettings) {
    seedSetting.run(k, v);
  }
}

// Ensure no_website_showcase template exists
const checkNoWeb = db.prepare('SELECT id FROM templates WHERE angle = ?').get('no_website_showcase');
if (!checkNoWeb) {
  db.prepare(`
    INSERT INTO templates (name, angle, subject_template, body_template, is_default)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    'No-Website Sample Page Pitch',
    'no_website_showcase',
    `quick page idea for {{business_name}}`,
    `Hi {{first_name}},

I came across {{business_name}} in {{city}} on Google and noticed there is no website linked on your profile yet.

I put together a simple sample site for {{business_name}} so people on phones can call or request a booking in one tap. I can add your real photos and hours and put it live for you if you like how it looks.

Okay if I send the link over?

Best,
{{my_name}}`,
    1
  );
}

// Safe idempotent migration: permanent WhatsApp chat title alias for instant extension matching
try {
  const leadCols = db.prepare("PRAGMA table_info(leads)").all().map(c => c.name);
  if (!leadCols.includes('whatsapp_alias')) {
    db.exec('ALTER TABLE leads ADD COLUMN whatsapp_alias TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_whatsapp_alias ON leads (LOWER(whatsapp_alias))');
} catch (_) {}

// Safe idempotent cleanup: clear stale follow-up dates on opted-out, DNC, or bounced email leads
try {
  db.exec(`
    UPDATE leads SET follow_up_at = NULL
    WHERE follow_up_at IS NOT NULL AND (
      opted_out = 1
      OR lower(COALESCE(tags, '')) LIKE '%do_not_contact%'
      OR lower(COALESCE(tags, '')) LIKE '%not_interested%'
      OR (lower(COALESCE(tags, '')) LIKE '%email_bounced%' AND (last_contact_channel = 'email' OR last_contact_channel IS NULL))
    )
  `);
} catch (_) {}

// Remove zero-lead ghost tiles so failed/stalled scans do not falsely block Resume
try {
  db.exec('DELETE FROM scan_tiles WHERE leads_found = 0');
} catch (_) {}

module.exports = db;
