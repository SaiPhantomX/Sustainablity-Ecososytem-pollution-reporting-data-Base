/**
 * api.js — In-browser REST-style API simulation
 * Task 2: All validation and CRUD logic lives here.
 * No server needed — works entirely offline in the browser.
 */

// ─── Constants ───────────────────────────────────────────────────────────────
const VALID_LEVELS = [
  'Good', 'Moderate', 'Unhealthy for SG',
  'Unhealthy', 'Very Unhealthy', 'Hazardous'
];
const DEVICE_ID_PATTERN = /^DEV-\d{3}$/;

// ─── In-memory store ──────────────────────────────────────────────────────────
let _store = [];
let _nextId = 41;

export function seedStore(readings) {
  _store = readings.map(r => ({ ...r }));
  const nums = readings.map(r => parseInt(r.reading_id.replace('RD-', ''), 10)).filter(n => !isNaN(n));
  _nextId = nums.length ? Math.max(...nums) + 1 : 41;
}

// ─── Validation ───────────────────────────────────────────────────────────────
function validateFields(data, requireAll = false) {
  const errors = {};

  if (requireAll || 'locality' in data) {
    if (typeof data.locality !== 'string' || data.locality.trim().length === 0) {
      errors.locality = 'Must be a non-empty string (max 100 characters).';
    } else if (data.locality.length > 100) {
      errors.locality = 'Exceeds maximum length of 100 characters.';
    }
  }

  if (requireAll || 'pm_value' in data) {
    if (data.pm_value !== null) {
      const v = Number(data.pm_value);
      if (isNaN(v) || v < 0 || v > 500) {
        errors.pm_value = 'Must be a number between 0 and 500, or null (sensor dropout).';
      }
    }
  }

  if (requireAll || 'level' in data) {
    if (!VALID_LEVELS.includes(data.level)) {
      errors.level = `Must be one of: ${VALID_LEVELS.join(', ')}.`;
    }
  }

  if (requireAll || 'recorded_at' in data) {
    const d = new Date(data.recorded_at);
    if (isNaN(d.getTime())) {
      errors.recorded_at = 'Must be a valid ISO 8601 datetime string.';
    } else if (d > new Date()) {
      errors.recorded_at = 'Cannot be a future timestamp.';
    }
  }

  if (requireAll || 'device_id' in data) {
    if (typeof data.device_id !== 'string' || !DEVICE_ID_PATTERN.test(data.device_id)) {
      errors.device_id = 'Must match pattern DEV-NNN (e.g. DEV-001).';
    }
  }

  return errors;
}

// ─── Unified error shape ──────────────────────────────────────────────────────
function makeError(code, message, fields = {}) {
  return { ok: false, status: code === 'NOT_FOUND' ? 404 : code === 'VALIDATION_ERROR' ? 422 : 400, body: { error: true, code, message, fields } };
}
function makeOk(body, status = 200) {
  return { ok: true, status, body };
}

// ─── API Handlers ─────────────────────────────────────────────────────────────

/**
 * GET /api/readings
 * Query params: locality, level, from (ISO), to (ISO)
 */
export function listReadings({ locality, level, from, to } = {}) {
  let results = [..._store];

  if (locality) {
    const q = locality.toLowerCase();
    results = results.filter(r => r.locality.toLowerCase().includes(q));
  }
  if (level) {
    if (!VALID_LEVELS.includes(level)) {
      return makeError('VALIDATION_ERROR', 'Invalid level filter.', { level: `Must be one of: ${VALID_LEVELS.join(', ')}.` });
    }
    results = results.filter(r => r.level === level);
  }
  if (from) {
    const fromDate = new Date(from);
    if (isNaN(fromDate.getTime())) return makeError('VALIDATION_ERROR', 'Invalid from date.', { from: 'Must be ISO 8601.' });
    results = results.filter(r => new Date(r.recorded_at) >= fromDate);
  }
  if (to) {
    const toDate = new Date(to);
    if (isNaN(toDate.getTime())) return makeError('VALIDATION_ERROR', 'Invalid to date.', { to: 'Must be ISO 8601.' });
    results = results.filter(r => new Date(r.recorded_at) <= toDate);
  }

  return makeOk({ count: results.length, results });
}

/**
 * GET /api/readings/:id
 */
export function getReading(id) {
  const record = _store.find(r => r.reading_id === id);
  if (!record) return makeError('NOT_FOUND', `Reading ${id} not found.`);
  return makeOk(record);
}

/**
 * POST /api/readings
 */
export function createReading(data) {
  const errors = validateFields(data, true);
  if (Object.keys(errors).length) {
    return makeError('VALIDATION_ERROR', 'One or more fields are invalid. Fix them and retry.', errors);
  }

  const reading_id = `RD-${String(_nextId++).padStart(3, '0')}`;
  const record = {
    reading_id,
    locality: data.locality.trim(),
    pm_value: data.pm_value === null ? null : Number(data.pm_value),
    level: data.level,
    recorded_at: data.recorded_at,
    device_id: data.device_id
  };
  _store.push(record);
  return makeOk(record, 201);
}

/**
 * PATCH /api/readings/:id
 */
export function updateReading(id, data) {
  const idx = _store.findIndex(r => r.reading_id === id);
  if (idx === -1) return makeError('NOT_FOUND', `Reading ${id} not found.`);

  const errors = validateFields(data, false);
  if (Object.keys(errors).length) {
    return makeError('VALIDATION_ERROR', 'One or more fields are invalid.', errors);
  }

  const updated = { ..._store[idx], ...data };
  if ('locality' in data) updated.locality = data.locality.trim();
  if ('pm_value' in data) updated.pm_value = data.pm_value === null ? null : Number(data.pm_value);
  _store[idx] = updated;
  return makeOk(updated);
}

/**
 * DELETE — not in scope but stubbed for completeness
 */
export function deleteReading(id) {
  const idx = _store.findIndex(r => r.reading_id === id);
  if (idx === -1) return makeError('NOT_FOUND', `Reading ${id} not found.`);
  _store.splice(idx, 1);
  return makeOk({ deleted: true, reading_id: id });
}

// ─── Utility exports ──────────────────────────────────────────────────────────
export function getAllReadings() { return [..._store]; }
export { VALID_LEVELS };
