const db = require('../db/database');

function parseJson(raw, fallback = null) {
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function hydrateJob(row) {
  if (!row) return null;
  return {
    ...row,
    payload: parseJson(row.payload_json, {}),
    result: parseJson(row.result_json, null)
  };
}

function enqueueJob(type, payload = {}, options = {}) {
  const cleanType = String(type || '').trim();
  if (!cleanType) throw new Error('Job type is required');
  const maxAttempts = Math.max(1, parseInt(options.maxAttempts, 10) || 3);
  const payloadJson = JSON.stringify(payload && typeof payload === 'object' ? payload : {});
  const info = db.prepare(`
    INSERT INTO jobs (type, payload_json, status, attempts, max_attempts)
    VALUES (?, ?, 'pending', 0, ?)
  `).run(cleanType, payloadJson, maxAttempts);
  return hydrateJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(info.lastInsertRowid));
}

const claimTx = db.transaction((type) => {
  const row = type
    ? db.prepare(`
        SELECT * FROM jobs
        WHERE status = 'pending' AND type = ? AND attempts < max_attempts
        ORDER BY id ASC
        LIMIT 1
      `).get(String(type).trim())
    : db.prepare(`
        SELECT * FROM jobs
        WHERE status = 'pending' AND attempts < max_attempts
        ORDER BY id ASC
        LIMIT 1
      `).get();
  if (!row) return null;
  db.prepare(`
    UPDATE jobs
    SET status = 'running', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(row.id);
  return db.prepare('SELECT * FROM jobs WHERE id = ?').get(row.id);
});

function claimNextJob(type = null) {
  return hydrateJob(claimTx(type));
}

function completeJob(id, result = null) {
  const resultJson = result === undefined || result === null ? null : JSON.stringify(result);
  db.prepare(`
    UPDATE jobs
    SET status = 'completed', result_json = ?, error_message = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(resultJson, id);
  return hydrateJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

function failJob(id, errorMessage = 'Job failed') {
  const row = db.prepare('SELECT attempts, max_attempts FROM jobs WHERE id = ?').get(id);
  if (!row) return null;
  const nextStatus = row.attempts < row.max_attempts ? 'pending' : 'failed';
  db.prepare(`
    UPDATE jobs
    SET status = ?, error_message = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(nextStatus, String(errorMessage || 'Job failed').slice(0, 1000), id);
  return hydrateJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

function recoverStuckJobs() {
  const info = db.prepare(`
    UPDATE jobs
    SET status = CASE WHEN attempts < max_attempts THEN 'pending' ELSE 'failed' END,
        updated_at = CURRENT_TIMESTAMP
    WHERE status = 'running'
  `).run();
  return info.changes || 0;
}

function listJobs({ status = null, limit = 50 } = {}) {
  const capped = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
  const rows = status
    ? db.prepare('SELECT * FROM jobs WHERE status = ? ORDER BY id DESC LIMIT ?').all(String(status).trim(), capped)
    : db.prepare('SELECT * FROM jobs ORDER BY id DESC LIMIT ?').all(capped);
  return rows.map(hydrateJob);
}

module.exports = {
  enqueueJob,
  claimNextJob,
  completeJob,
  failJob,
  recoverStuckJobs,
  listJobs
};
