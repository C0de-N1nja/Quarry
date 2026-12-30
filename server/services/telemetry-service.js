const fs = require('fs');
const readline = require('readline');
const noWebsiteVerifier = require('./no-website-verifier');

/**
 * TelemetryService: Tracks real-time Google Maps scraping metrics,
 * stream-parses newly landed places from disk, and broadcasts updates via SSE and polling.
 */
class TelemetryService {
  constructor() {
    this.jobs = new Map();
  }

  /**
   * Initializes a new telemetry job record
   */
  initJob(jobId, { keyword, city, limit, workers = 8, wholeCity = false, resume = false, campaignId = null }) {
    const existing = this.jobs.get(jobId);
    const existingSubscribers = existing && existing.subscribers ? existing.subscribers : new Set();
    const isAlreadyActive = existing && !['completed', 'error', 'cancelled'].includes(existing.status);
    if (isAlreadyActive) {
      if (keyword) existing.keyword = keyword;
      if (city) existing.city = city;
      if (limit) existing.targetLimit = limit;
      if (wholeCity) existing.wholeCity = true;
      if (resume) existing.resume = true;
      if (campaignId !== null && campaignId !== undefined) existing.campaignId = campaignId;
      this.broadcast(jobId);
      return existing;
    }

    const job = {
      jobId,
      status: 'initializing',
      keyword,
      city,
      targetLimit: limit,
      wholeCity: Boolean(wholeCity),
      resume: Boolean(resume),
      campaignId: campaignId || null,
      placesHarvested: 0,
      uniqueBusinesses: 0,
      withWebsiteCount: 0,
      noWebsiteCount: 0,
      currentSubRegion: city,
      activeTileLabel: null,
      tilesCompleted: 0,
      totalTiles: 1,
      activeWorkers: workers,
      speedPerMin: 0,
      percent: 0,
      startTime: Date.now(),
      elapsedSeconds: 0,
      recentPlaces: [],
      streamedPlaces: [],
      found: null,
      inserted: null,
      upgraded: null,
      result: null,
      subscribers: existingSubscribers,
      seenTitles: new Set(),
      childProcesses: new Set(),
      lastReadOffset: 0,
      watchInterval: null,
      error: null
    };

    this.jobs.set(jobId, job);
    this.broadcast(jobId);
    return job;
  }

  getJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return null;

    // Return clean JSON payload without circular/internal structures
    return {
      jobId: job.jobId,
      status: job.status,
      keyword: job.keyword,
      city: job.city,
      targetLimit: job.targetLimit,
      wholeCity: Boolean(job.wholeCity),
      resume: Boolean(job.resume),
      campaignId: job.campaignId || null,
      placesHarvested: job.placesHarvested,
      uniqueBusinesses: job.uniqueBusinesses,
      withWebsiteCount: job.withWebsiteCount || 0,
      noWebsiteCount: job.noWebsiteCount,
      currentSubRegion: job.currentSubRegion,
      tilesCompleted: job.tilesCompleted || 0,
      totalTiles: job.totalTiles || 1,
      activeWorkers: job.activeWorkers,
      speedPerMin: job.speedPerMin,
      percent: job.percent,
      isCancelled: !!job.isCancelled,
      elapsedSeconds: Math.floor((Date.now() - job.startTime) / 1000),
      recentPlaces: job.recentPlaces,
      streamedPlaces: job.streamedPlaces || [],
      found: job.found ?? null,
      inserted: job.inserted ?? null,
      upgraded: job.upgraded ?? null,
      result: job.status === 'completed' ? (job.result || null) : null,
      error: job.error
    };
  }

  /**
   * Lists all currently active (non-terminal) jobs, newest first
   */
  getActiveJobs() {
    const terminal = new Set(['completed', 'error', 'cancelled']);
    const list = [];
    for (const job of this.jobs.values()) {
      if (!terminal.has(job.status)) {
        const snap = this.getJob(job.jobId);
        if (snap) {
          // Omit bulky streamedPlaces list on the discovery endpoint; poller fetches full telemetry
          const { streamedPlaces, result, ...compact } = snap;
          list.push(compact);
        }
      }
    }
    list.sort((a, b) => (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0));
    return list;
  }

  /**
   * Begins tracking the growing results file on disk
   */
  startWatching(jobId, filePath) {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.status = 'scraping';
    this.broadcast(jobId);

    // Poll file every 600ms for newly written JSON lines
    job.watchInterval = setInterval(() => {
      this.readNewPlaces(jobId, filePath);
    }, 600);
  }

  /**
   * Reads new lines appended to the JSONL results file using byte offset tracking
   */
  readNewPlaces(jobId, filePath) {
    const job = this.jobs.get(jobId);
    if (!job || !fs.existsSync(filePath)) return;

    try {
      const stats = fs.statSync(filePath);
      if (stats.size <= job.lastReadOffset) return;

      const bytesToRead = stats.size - job.lastReadOffset;
      if (bytesToRead <= 0) return;

      const fd = fs.openSync(filePath, 'r');
      const buffer = Buffer.alloc(bytesToRead);
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, buffer, 0, bytesToRead, job.lastReadOffset);
      } finally {
        fs.closeSync(fd);
      }

      if (bytesRead <= 0) return;

      // Find the last newline in buffer (0x0a = '\n')
      // Only process complete lines up to the last complete newline.
      // Any trailing partial line remains unread until its newline is written in a future tick.
      const lastNewlineIdx = buffer.lastIndexOf(0x0a);
      if (lastNewlineIdx === -1) {
        return; // No complete line yet, wait for next poll
      }

      const validChunk = buffer.subarray(0, lastNewlineIdx);
      // Advance offset exactly past the last complete newline
      job.lastReadOffset += (lastNewlineIdx + 1);

      const lines = validChunk.toString('utf8').split('\n');
      let addedAny = false;

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        try {
          const parsed = JSON.parse(trimmed);
          const items = Array.isArray(parsed) ? parsed : [parsed];
          for (const place of items) {
          if (!place || typeof place !== 'object') continue;
          const title = (place.title || '').trim();
          if (!title || title.length < 2) continue;

          job.placesHarvested++;
          const titleKey = title.toLowerCase();
          const rawWeb = (place.web_site || '').trim();
          const isNoWeb = !rawWeb || noWebsiteVerifier.isSocialOrAggregator(rawWeb);

          if (!job.seenTitles.has(titleKey)) {
            job.seenTitles.add(titleKey);
            job.uniqueBusinesses++;
            if (isNoWeb) {
              job.noWebsiteCount++;
            } else {
              job.withWebsiteCount = (job.withWebsiteCount || 0) + 1;
            }
          }

          let placeCity = job.city;
          if (place.complete_address?.city) {
            placeCity = place.complete_address.city;
          } else if (place.address && place.address.includes(',')) {
            const parts = place.address.split(',');
            if (parts.length >= 2) placeCity = parts[1].trim();
          }
          if (!job.activeTileLabel && placeCity) {
            job.currentSubRegion = placeCity;
          }

          const rating = place.review_rating ? parseFloat(place.review_rating) : null;
          const reviews = place.review_count ? parseInt(place.review_count, 10) : 0;
          const lat = place.latitude ?? place.lat ?? null;
          const lng = place.longitude ?? place.long ?? place.lng ?? null;

          // Append unique business to live streamedPlaces feed for instant UI rendering
          if (job.streamedPlaces && !job.streamedPlaces.some(p => p.business_name.toLowerCase() === titleKey)) {
            job.streamedPlaces.push({
              id: `live-${job.jobId}-${job.streamedPlaces.length + 1}`,
              business_name: title,
              category: job.keyword,
              city: placeCity || job.city,
              address: place.address || '',
              rating: rating || 4.2,
              reviews_count: reviews || 0,
              phone: place.phone || null,
              website: rawWeb || null,
              has_no_website: isNoWeb,
              latitude: lat ? parseFloat(lat) : null,
              longitude: lng ? parseFloat(lng) : null
            });
          }

          // Maintain recent places queue (newest first, max 6 items)
          job.recentPlaces.unshift({
            name: title,
            city: placeCity || job.city,
            rating: rating,
            reviews: reviews,
            hasNoWebsite: isNoWeb,
            phone: place.phone || null,
            discoveredAt: Date.now()
          });

          if (job.recentPlaces.length > 6) {
            job.recentPlaces.pop();
          }

          addedAny = true;
          }
        } catch (jsonErr) {}
      }

      if (addedAny) {
        const elapsed = Math.max(1, (Date.now() - job.startTime) / 1000);
        job.speedPerMin = Math.round((job.placesHarvested / elapsed) * 60);
        if (job.wholeCity && (job.totalTiles || 1) > 1) {
          const tilePct = Math.round(((job.tilesCompleted || 0) / job.totalTiles) * 95);
          job.percent = Math.max(5, Math.min(98, tilePct + Math.min(5, Math.floor(job.uniqueBusinesses / 40))));
        } else {
          const leadPct = Math.round((job.placesHarvested / Math.max(1, job.targetLimit)) * 100);
          const tilePct = (job.totalTiles || 1) > 1
            ? Math.round(((job.tilesCompleted || 0) / job.totalTiles) * 95)
            : 0;
          job.percent = Math.min(99, Math.max(leadPct, tilePct));
        }
        this.broadcast(jobId);
      }
    } catch (err) {
      // Non-fatal read error; next tick will retry
    }
  }

  /**
   * Updates job stage status
   */
  updateStatus(jobId, status, extra = {}) {
    const job = this.jobs.get(jobId);
    if (!job) return;

    const nextStatus = job.isCancelled ? 'cancelled' : status;
    job.status = nextStatus;
    Object.assign(job, extra);

    if (nextStatus === 'completed' || nextStatus === 'error' || nextStatus === 'cancelled' || nextStatus === 'deduplicating' || nextStatus === 'saving') {
      if (job.watchInterval) {
        clearInterval(job.watchInterval);
        job.watchInterval = null;
      }
      if (nextStatus === 'completed') {
        job.percent = 100;
      }
    }

    this.broadcast(jobId);

    // Expire terminal jobs from memory after 10 minutes
    if (nextStatus === 'completed' || nextStatus === 'error' || nextStatus === 'cancelled') {
      setTimeout(() => {
        this.jobs.delete(jobId);
      }, 600000);
    }
  }

  /**
   * Subscribes an Express response stream to Server-Sent Events (SSE)
   */
  subscribeSSE(jobId, res) {
    let job = this.jobs.get(jobId);
    if (!job) {
      job = this.initJob(jobId, { keyword: '', city: '', limit: 100 });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    res.write(`data: ${JSON.stringify(this.getJob(jobId))}\n\n`);
    job.subscribers.add(res);

    res.on('close', () => {
      job.subscribers.delete(res);
    });
  }

  /**
   * Broadcasts current telemetry state to all SSE subscribers
   */
  broadcast(jobId) {
    const job = this.jobs.get(jobId);
    if (!job || !job.subscribers || job.subscribers.size === 0) return;

    const payload = JSON.stringify(this.getJob(jobId));
    for (const res of job.subscribers) {
      try {
        res.write(`data: ${payload}\n\n`);
      } catch (err) {
        job.subscribers.delete(res);
      }
    }
  }

  /**
   * Updates multi-tile GPS grid progress label and smooth progress percent
   */
  setTileProgress(jobId, label, completedTiles = 0, totalTiles = 1) {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.activeTileLabel = label || null;
    if (label) {
      job.currentSubRegion = label;
    }
    job.tilesCompleted = completedTiles;
    job.totalTiles = Math.max(1, totalTiles);

    if (job.totalTiles > 1) {
      const tilePct = Math.min(95, Math.round((completedTiles / job.totalTiles) * 95));
      if (tilePct > (job.percent || 0)) {
        job.percent = tilePct;
      }
    }

    this.broadcast(jobId);
  }

  /**
   * Registers a running child process (supports multiple concurrent tile processes)
   * for immediate cancellation control
   */
  registerProcess(jobId, childProcess) {
    const job = this.jobs.get(jobId);
    if (!job || !childProcess) return;
    if (!job.childProcesses) {
      job.childProcesses = new Set();
    }
    job.childProcesses.add(childProcess);
    job.childProcess = childProcess;
  }

  /**
   * Unregisters a completed child process
   */
  unregisterProcess(jobId, childProcess) {
    const job = this.jobs.get(jobId);
    if (!job || !childProcess) return;
    if (job.childProcesses) {
      job.childProcesses.delete(childProcess);
    }
    if (job.childProcess === childProcess) {
      job.childProcess = job.childProcesses && job.childProcesses.size > 0
        ? Array.from(job.childProcesses)[0]
        : null;
    }
  }

  /**
   * Cancels a running job and halts all tracked child processes
   */
  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return false;

    job.isCancelled = true;
    job.status = 'cancelled';

    if (job.watchInterval) {
      clearInterval(job.watchInterval);
      job.watchInterval = null;
    }

    const targets = new Set();
    if (job.childProcesses) {
      for (const proc of job.childProcesses) targets.add(proc);
    }
    if (job.childProcess) targets.add(job.childProcess);

    for (const proc of targets) {
      const pid = proc.pid;
      if (pid) {
        try {
          process.kill(-pid, 'SIGTERM');
        } catch {
          try { proc.kill('SIGTERM'); } catch {}
        }
        setTimeout(() => {
          try {
            process.kill(-pid, 'SIGKILL');
          } catch {
            try { proc.kill('SIGKILL'); } catch {}
          }
        }, 1500);
      } else {
        try { proc.kill('SIGTERM'); } catch {}
      }
    }

    if (job.childProcesses) job.childProcesses.clear();
    job.childProcess = null;

    this.broadcast(jobId);
    setTimeout(() => {
      this.jobs.delete(jobId);
    }, 600000);
    return true;
  }

  /**
   * Reaps all active scraper/browser process groups (called on server SIGINT/SIGTERM).
   */
  cancelAllJobs(immediateKill = false) {
    const sig = immediateKill ? 'SIGKILL' : 'SIGTERM';
    for (const job of this.jobs.values()) {
      job.isCancelled = true;
      job.status = 'cancelled';
      if (job.watchInterval) {
        clearInterval(job.watchInterval);
        job.watchInterval = null;
      }
      const targets = new Set();
      if (job.childProcesses) {
        for (const proc of job.childProcesses) targets.add(proc);
      }
      if (job.childProcess) targets.add(job.childProcess);
      for (const proc of targets) {
        const pid = proc?.pid;
        if (pid) {
          try { process.kill(-pid, sig); } catch {
            try { proc.kill(sig); } catch {}
          }
        } else {
          try { proc?.kill(sig); } catch {}
        }
      }
      if (job.childProcesses) job.childProcesses.clear();
      job.childProcess = null;
    }
  }
}

module.exports = new TelemetryService();
