const os = require('os');
// Configure libuv threadpool size to leverage full hardware concurrency
const CPU_COUNT = os.cpus().length || 4;
process.env.UV_THREADPOOL_SIZE = String(Math.max(8, CPU_COUNT));

const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('dotenv').config();

const leadsRouter = require('./routes/leads');
const searchRouter = require('./routes/search');
const osintRouter = require('./routes/osint');
const settingsRouter = require('./routes/settings');
const radarRouter = require('./routes/radar');
const exportRouter = require('./routes/export');
const notionRouter = require('./routes/notion');
const templatesRouter = require('./routes/templates');
const campaignsRouter = require('./routes/campaigns');
const eventsRouter = require('./routes/events');
const geoRouter = require('./routes/geo');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Robots.txt explicit allow-all for web inspection and tunnels
app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.send('User-agent: *\nAllow: /\n');
});

// Core REST API Routes
app.use('/api/leads', leadsRouter);
app.use('/api/search', searchRouter);
app.use('/api/osint', osintRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/radar', radarRouter);
app.use('/api/export', exportRouter);
app.use('/api/notion', notionRouter);
app.use('/api/templates', templatesRouter);
app.use('/api/campaigns', campaignsRouter);
app.use('/api/events', eventsRouter);
app.use('/api/geo', geoRouter);

// Optional on-demand Lighthouse audit endpoint (keeps batch audits fast and RAM-safe)
app.post('/api/audit/lighthouse', async (req, res) => {
  const targetUrl = req.body?.url;
  if (!targetUrl || typeof targetUrl !== 'string') {
    return res.status(400).json({ ok: false, reason: 'Target url is required' });
  }
  try {
    const lighthouseAuditService = require('./services/lighthouse-audit-service');
    const result = await lighthouseAuditService.runLighthouse(targetUrl, {
      timeoutMs: req.body?.timeoutMs
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, reason: err.message || 'Lighthouse audit failed' });
  }
});

// Root health endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'Quarry Lead Hunting & OSINT Engine'
  });
});

// Serve static client assets if built
const clientDistPath = path.join(__dirname, '../client/dist');
app.use(express.static(clientDistPath));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  const indexPath = path.join(clientDistPath, 'index.html');
  res.sendFile(indexPath, (err) => {
    if (err) next();
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Internal server error'
  });
});

if (require.main === module) {
  const hardwareGovernor = require('./services/hardware-governor');
  const jevService = require('./services/jev-service');
  const profile = hardwareGovernor.getProfile();
  const jevStatus = jevService.getStatus();

  const server = app.listen(PORT, () => {
    console.log(`[Quarry Server] Minimal Core Running on http://localhost:${PORT}`);
    console.log(`[Hardware Governor] Detected ${profile.cpuCores} CPU cores, ${profile.totalMemoryGb}GB RAM (Safe Workers: ${profile.recommendedMapsConcurrency} Maps / ${profile.recommendedOsintConcurrency} OSINT)`);
    if (jevStatus.configured) {
      console.log(`[Jev AI] Active & Ready (${jevStatus.provider} - Key: ${jevStatus.keyPreview})`);
    } else {
      console.log(`[Jev AI] Optional key not set -> Running built-in local heuristics & regex engine`);
    }
    const bulkEmailService = require('./services/bulk-email-service');
    bulkEmailService.startAutoBounceSync();
    try {
      require('./services/imap-reply-sync').startAutoReplySync();
    } catch (_) {}
    try {
      require('./services/notion-service').startAutoOpenSync();
    } catch (_) {}
    try {
      require('./services/autopilot-service').start();
    } catch (_) {}
    // Recover any background jobs left in 'running' state by a prior crash/restart
    try {
      const recovered = require('./services/job-queue-service').recoverStuckJobs();
      if (recovered > 0) console.log(`[Job Queue] Recovered ${recovered} stuck job(s)`);
    } catch (_) {}
    // Clean any orphaned Quarry headless browsers and stale scan temp dirs left by a prior crash/OOM
    try {
      const mapsScraperService = require('./services/maps-scraper-service');
      mapsScraperService.reapOrphanedQuarryBrowsers({ force: true });
      mapsScraperService.cleanupStaleScanTempDirs();
    } catch (_) {}
  });
  // Disable Node's default 5-minute requestTimeout so long-running scrapes never abort mid-flight
  server.requestTimeout = 0;
  server.headersTimeout = 65000;

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Quarry Server] ${signal} received; reaping active scraper processes...`);
    try {
      require('./services/telemetry-service').cancelAllJobs(true);
    } catch (_) {}
    try {
      require('./services/maps-scraper-service').reapOrphanedQuarryBrowsers({ force: true });
    } catch (_) {}
    const fallback = setTimeout(() => process.exit(0), 1000);
    fallback.unref();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  // Prevent transient async/socket errors from silently killing port 5000 under node --watch
  process.on('unhandledRejection', (reason) => {
    console.error('[Quarry Server] Unhandled rejection:', reason?.stack || reason?.message || reason);
  });
  process.on('uncaughtException', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`[Quarry Server] Fatal bind error (${err.code}):`, err.message);
      process.exit(1);
    }
    console.error('[Quarry Server] Uncaught exception (kept alive):', err?.stack || err?.message || err);
  });
}

module.exports = app;
