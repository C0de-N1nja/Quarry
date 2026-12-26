const os = require('os');
const path = require('path');
try {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
} catch {}

/**
 * HardwareGovernor - Automatic CPU & Memory Resource Management
 * 
 * Dynamically profiles the host system (CPU cores, Total RAM, Free RAM)
 * to calculate safe, optimal worker concurrency across all processor types:
 * - Apple Silicon (M1/M2/M3/M4 ARM64)
 * - Intel / AMD x86_64
 * - Low-spec dual-core laptops & budget cloud VPS
 * - High-end multi-core developer workstations
 * 
 * Guarantees:
 * 1. Headroom Principle: Leaves CPU cores free for the operating system and dashboard UI.
 * 2. RAM Guardrail: Limits browser workers on machines with < 4GB RAM to prevent OOM freezes.
 * 3. User Override: Allows explicit .env tuning (MAPS_CONCURRENCY, OSINT_CONCURRENCY).
 */
class HardwareGovernor {
  constructor() {
    this.cores = (os.cpus() && os.cpus().length) || 4;
    this.totalMemBytes = os.totalmem() || (8 * 1024 * 1024 * 1024);
    this.totalMemGb = Math.round(this.totalMemBytes / (1024 * 1024 * 1024));
  }

  getPreset() {
    try {
      const Setting = require('../models/Setting');
      const val = String(Setting.get('performance_preset') || 'balanced').toLowerCase().trim();
      if (val === 'eco' || val === 'balanced' || val === 'turbo') return val;
    } catch {}
    return 'balanced';
  }

  /**
   * Safe Maps Scraper Concurrency
   * @param {number} queryCount - Number of search query permutations
   * @returns {number} Optimal concurrent browser instances
   */
  getMapsConcurrency(queryCount = 1) {
    if (process.env.MAPS_CONCURRENCY) {
      const parsed = parseInt(process.env.MAPS_CONCURRENCY, 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }

    const preset = this.getPreset();
    let safeWorkers = preset === 'eco'
      ? Math.max(1, Math.min(Math.floor(this.cores / 2), 4))
      : preset === 'turbo'
        ? Math.max(2, Math.min(this.cores, 12))
        : Math.max(2, Math.min(this.cores - 1, 10));

    // Guardrail against RAM exhaustion (each Chromium instance uses ~300-450MB)
    const freeMemGb = (os.freemem() || 0) / (1024 * 1024 * 1024);
    if (this.totalMemGb < 4 || freeMemGb < 2.5) {
      safeWorkers = Math.min(safeWorkers, preset === 'eco' ? 2 : 4);
    } else if (freeMemGb < 4 && preset !== 'turbo') {
      safeWorkers = Math.min(safeWorkers, 6);
    }
    if (this.totalMemGb < 2) {
      safeWorkers = 1;
    }

    // Never spin up more workers than active queries
    if (queryCount && queryCount > 0) {
      return Math.min(safeWorkers, Math.max(1, queryCount));
    }

    return safeWorkers;
  }

  /**
   * Safe OSINT Verification Concurrency (network I/O bound)
   * @returns {number} Optimal concurrent OSINT workers
   */
  getOsintConcurrency() {
    if (process.env.OSINT_CONCURRENCY) {
      const parsed = parseInt(process.env.OSINT_CONCURRENCY, 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }

    const preset = this.getPreset();
    if (this.cores <= 2 || this.totalMemGb < 4) {
      return preset === 'eco' ? 2 : (preset === 'turbo' ? 6 : 3);
    }

    if (preset === 'eco') return Math.max(2, Math.min(Math.floor(this.cores / 2), 4));
    if (preset === 'turbo') return Math.max(4, Math.min(this.cores, 10));
    return Math.max(4, Math.min(this.cores, 8));
  }

  /**
   * Safe Website Audit Concurrency (pure HTTP/DNS I/O bound, minimal RAM)
   * @returns {number} Optimal concurrent audit workers
   */
  getAuditConcurrency() {
    if (process.env.AUDIT_CONCURRENCY) {
      const parsed = parseInt(process.env.AUDIT_CONCURRENCY, 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }

    const preset = this.getPreset();
    if (this.cores <= 2 || this.totalMemGb < 4) {
      return preset === 'eco' ? 4 : (preset === 'turbo' ? 10 : 6);
    }

    if (preset === 'eco') return Math.max(4, Math.min(this.cores, 8));
    if (preset === 'turbo') return Math.max(10, Math.min(this.cores * 3, 32));
    return Math.max(6, Math.min(this.cores * 2, 24));
  }

  /**
   * Get System Profile for Telemetry and Diagnostics
   */
  getProfile() {
    return {
      preset: this.getPreset(),
      cpuCores: this.cores,
      totalMemoryGb: this.totalMemGb,
      freeMemoryGb: Math.round((os.freemem() || 0) / (1024 * 1024 * 1024)),
      recommendedMapsConcurrency: this.getMapsConcurrency(12),
      recommendedOsintConcurrency: this.getOsintConcurrency(),
      recommendedAuditConcurrency: this.getAuditConcurrency()
    };
  }
}

module.exports = new HardwareGovernor();
