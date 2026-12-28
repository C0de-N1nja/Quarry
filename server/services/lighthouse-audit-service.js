const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const DEFAULT_TIMEOUT_MS = 45000;
const MAX_ISSUES = 10;

function findQuarryBrowserBinary() {
  const browserDir = (process.env.PLAYWRIGHT_BROWSERS_PATH || '').trim()
    || path.join(os.homedir(), '.local', 'share', 'quarry-browsers');

  let entries = [];
  try {
    entries = fs.readdirSync(browserDir);
  } catch {
    return null;
  }

  // Prefer full chromium over headless_shell for Lighthouse stability.
  const fullDirs = entries
    .filter((name) => /^chromium-\d+/.test(name))
    .sort()
    .reverse();

  const fullCandidates = [
    'chrome-linux64/chrome',
    'chrome-linux/chrome',
    'chrome-mac/Chromium.app/Contents/MacOS/Chromium'
  ];

  for (const dir of fullDirs) {
    for (const rel of fullCandidates) {
      const candidate = path.join(browserDir, dir, rel);
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  const shellDirs = entries
    .filter((name) => /^chromium_headless_shell-\d+/.test(name))
    .sort()
    .reverse();

  const shellCandidates = [
    'chrome-headless-shell-linux64/chrome-headless-shell',
    'chrome-linux/headless_shell'
  ];

  for (const dir of shellDirs) {
    for (const rel of shellCandidates) {
      const candidate = path.join(browserDir, dir, rel);
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  return null;
}

function forceKillChrome(pid, userDataDir) {
  if (pid && typeof pid === 'number') {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // Process group may not exist or already exited.
    }
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Process may already have exited.
    }
  }
  // Snap Chromium wraps the browser in a separate session/cgroup, so kill by exact temp profile dir too.
  if (userDataDir && process.platform !== 'win32' && userDataDir.includes('quarry-lh-')) {
    try {
      execFileSync('pkill', ['-9', '-f', '--', `--user-data-dir=${userDataDir}`], { stdio: 'ignore' });
    } catch {
      // No matching processes left.
    }
  }
  if (userDataDir && userDataDir.includes('quarry-lh-')) {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Best-effort temp profile cleanup.
    }
  }
}

function roundScore(raw) {
  if (typeof raw !== 'number' || Number.isNaN(raw)) return null;
  return Math.round(raw * 100);
}

function roundMetric(raw, decimals = 0) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const factor = 10 ** decimals;
  return Math.round(raw * factor) / factor;
}

/**
 * LighthouseAuditService: Optional on-demand programmatic Lighthouse audits.
 * Uses lazy ESM dynamic imports and guarantees Chromium termination in finally.
 */
class LighthouseAuditService {
  cleanUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    let u = rawUrl.trim();
    if (!u) return null;
    if (!u.startsWith('http://') && !u.startsWith('https://')) {
      u = `https://${u}`;
    }
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.href;
    } catch {
      return null;
    }
  }

  resolveChromium() {
    const explicitCandidates = [
      process.env.CHROME_PATH,
      process.env.PUPPETEER_EXECUTABLE_PATH
    ].filter(Boolean);

    for (const candidate of explicitCandidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // Ignore unreadable paths.
      }
    }

    // Prefer Quarry's direct Chromium binary over Snap wrappers so child processes terminate cleanly.
    const quarryBinary = findQuarryBrowserBinary();
    if (quarryBinary) return quarryBinary;

    const systemCandidates = [
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/snap/bin/chromium'
    ];

    for (const candidate of systemCandidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // Ignore unreadable paths.
      }
    }

    return null;
  }

  async runLighthouse(targetUrl, options = {}) {
    const clean = this.cleanUrl(targetUrl);
    if (!clean) {
      return { ok: false, reason: 'Invalid or missing target URL' };
    }

    const chromePath = options.chromePath || this.resolveChromium();
    if (!chromePath) {
      return { ok: false, reason: 'No Chromium/Chrome binary found' };
    }

    const timeoutMs = Math.max(5000, Math.min(90000, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS));

    let lighthouseFn = null;
    let chromeLauncher = null;
    try {
      const [lhMod, clMod] = await Promise.all([
        import('lighthouse'),
        import('chrome-launcher')
      ]);
      lighthouseFn = lhMod.default || lhMod.lighthouse || lhMod;
      chromeLauncher = clMod.default && typeof clMod.default.launch === 'function'
        ? clMod.default
        : clMod;
      if (typeof lighthouseFn !== 'function' || typeof chromeLauncher?.launch !== 'function') {
        return { ok: false, reason: 'Lighthouse or chrome-launcher module export unavailable' };
      }
    } catch (err) {
      return { ok: false, reason: `Failed to load Lighthouse modules: ${err.message}` };
    }

    let chrome = null;
    let timer = null;
    const userDataDir = path.join(os.tmpdir(), `quarry-lh-${crypto.randomBytes(6).toString('hex')}`);

    const runWithTimeout = async () => {
      fs.mkdirSync(userDataDir, { recursive: true });
      chrome = await chromeLauncher.launch({
        chromePath,
        userDataDir,
        chromeFlags: [
          '--headless=new',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions'
        ],
        logLevel: 'error'
      });

      const flags = {
        port: chrome.port,
        logLevel: 'error',
        output: 'json',
        onlyCategories: ['performance', 'accessibility', 'seo', 'best-practices'],
        maxWaitForLoad: Math.max(5000, timeoutMs - 5000)
      };

      return lighthouseFn(clean, flags);
    };

    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Lighthouse timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      const workPromise = runWithTimeout();
      // Prevent unhandled rejection if timeout settles first.
      workPromise.catch(() => {});

      const runnerResult = await Promise.race([workPromise, timeoutPromise]);
      const lhr = runnerResult?.lhr;

      if (!lhr || typeof lhr !== 'object') {
        return { ok: false, reason: 'Lighthouse returned no report data' };
      }

      if (lhr.runtimeError && lhr.runtimeError.code && lhr.runtimeError.code !== 'NO_ERROR') {
        return {
          ok: false,
          reason: lhr.runtimeError.message || `Lighthouse runtime error: ${lhr.runtimeError.code}`
        };
      }

      const cats = lhr.categories || {};
      const audits = lhr.audits || {};

      const issues = Object.values(audits)
        .filter((audit) => (
          audit &&
          typeof audit.score === 'number' &&
          audit.score < 0.9 &&
          audit.scoreDisplayMode !== 'informative' &&
          audit.scoreDisplayMode !== 'notApplicable' &&
          audit.scoreDisplayMode !== 'manual'
        ))
        .sort((a, b) => a.score - b.score)
        .slice(0, MAX_ISSUES)
        .map((audit) => ({
          id: audit.id,
          title: audit.title,
          score: roundScore(audit.score),
          displayValue: audit.displayValue || null
        }));

      return {
        ok: true,
        url: lhr.finalDisplayedUrl || clean,
        scores: {
          performance: roundScore(cats.performance?.score),
          accessibility: roundScore(cats.accessibility?.score),
          seo: roundScore(cats.seo?.score),
          bestPractices: roundScore(cats['best-practices']?.score)
        },
        metrics: {
          lcpMs: roundMetric(audits['largest-contentful-paint']?.numericValue, 0),
          fcpMs: roundMetric(audits['first-contentful-paint']?.numericValue, 0),
          cls: roundMetric(audits['cumulative-layout-shift']?.numericValue, 3)
        },
        issues
      };
    } catch (err) {
      return { ok: false, reason: err.message || 'Lighthouse audit failed' };
    } finally {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (chrome) {
        const pid = chrome.pid;
        try {
          await chrome.kill();
        } catch {
          // Proceed to hard kill fallback.
        }
        forceKillChrome(pid, userDataDir);
        chrome = null;
      } else {
        forceKillChrome(null, userDataDir);
      }
    }
  }
}

module.exports = new LighthouseAuditService();
