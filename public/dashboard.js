/**
 * dashboard.js — AirWatch Health Department Dashboard
 * Task 2 (API use) + Task 5 (state handling, error states, offline)
 */
import { seedStore, listReadings, createReading, updateReading, VALID_LEVELS } from './api.js';

// ─── Constants ────────────────────────────────────────────────────────────────
const REFRESH_MS = 30_000;
const LEVEL_COLORS = {
  'Good':             '#22c55e',
  'Moderate':         '#eab308',
  'Unhealthy for SG': '#f97316',
  'Unhealthy':        '#ef4444',
  'Very Unhealthy':   '#9333ea',
  'Hazardous':        '#dc2626',
};
const LEVEL_ICONS = {
  'Good':'🟢','Moderate':'🟡','Unhealthy for SG':'🟠',
  'Unhealthy':'🔴','Very Unhealthy':'🟣','Hazardous':'💀'
};
const LEVEL_CSS = {
  'Good':'lvl-Good','Moderate':'lvl-Moderate','Unhealthy for SG':'lvl-USG',
  'Unhealthy':'lvl-Unhealthy','Very Unhealthy':'lvl-VeryUnhealthy','Hazardous':'lvl-Hazardous'
};

// ─── State ────────────────────────────────────────────────────────────────────
let allReadings = [];
let filteredReadings = [];
let charts = {};
let isOnline = navigator.onLine;
let _editingId = null;

// ─── Boot ─────────────────────────────────────────────────────────────────────
window.addEventListener('online',  () => { isOnline = true;  document.getElementById('offlineBanner').classList.add('hidden'); });
window.addEventListener('offline', () => { isOnline = false; document.getElementById('offlineBanner').classList.remove('hidden'); });

async function boot() {
  try {
    const res  = await fetch('../data/sample_readings.json');
    const data = await res.json();
    seedStore(data);
    allReadings = data;
  } catch {
    // If fetch fails (offline / file protocol), fall back to empty store
    isOnline = false;
    document.getElementById('offlineBanner').classList.remove('hidden');
    allReadings = [];
  }
  applyFilters();
  initCharts();
  renderAll();
  setInterval(refresh, REFRESH_MS);
}

async function refresh() {
  // Re-query the API (which is in-memory; simulates a network round-trip)
  const result = doListReadings();
  if (result.ok) {
    filteredReadings = result.body.results;
    renderTable(filteredReadings);
    renderKPIs(filteredReadings);
    updateCharts(filteredReadings);
    document.getElementById('lastUpdated').textContent = new Date().toLocaleTimeString('en-IN');
  }
}

// ─── Filters ──────────────────────────────────────────────────────────────────
function applyFilters() {
  const locality = document.getElementById('filterLocality').value.trim();
  const level    = document.getElementById('filterLevel').value;
  const from     = toISO(document.getElementById('filterFrom').value);
  const to       = toISO(document.getElementById('filterTo').value);
  document.getElementById('filterError').classList.add('hidden');

  const result = listReadings({ locality: locality || undefined, level: level || undefined, from: from || undefined, to: to || undefined });
  if (!result.ok) {
    const el = document.getElementById('filterError');
    el.textContent = result.body.message;
    el.classList.remove('hidden');
    return;
  }
  filteredReadings = result.body.results;
}

function doListReadings() {
  const locality = document.getElementById('filterLocality').value.trim();
  const level    = document.getElementById('filterLevel').value;
  const from     = toISO(document.getElementById('filterFrom').value);
  const to       = toISO(document.getElementById('filterTo').value);
  return listReadings({ locality: locality || undefined, level: level || undefined, from: from || undefined, to: to || undefined });
}

function toISO(dtLocal) {
  if (!dtLocal) return '';
  return new Date(dtLocal).toISOString();
}

document.getElementById('btnApply').addEventListener('click', () => { applyFilters(); renderAll(); });
document.getElementById('btnReset').addEventListener('click', () => {
  ['filterLocality','filterFrom','filterTo'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('filterLevel').value = '';
  applyFilters(); renderAll();
});

// ─── KPIs ─────────────────────────────────────────────────────────────────────
function renderKPIs(readings) {
  const localities   = new Set(readings.map(r => r.locality).filter(Boolean));
  const hazardous    = readings.filter(r => r.level === 'Hazardous').length;
  const missing      = readings.filter(r => r.pm_value === null).length;
  const validPMs     = readings.map(r => r.pm_value).filter(v => v !== null);
  const avgPM        = validPMs.length ? (validPMs.reduce((a,b) => a+b, 0) / validPMs.length).toFixed(1) : '—';

  setText('kpiTotal',    readings.length);
  setText('kpiAffected', localities.size);
  setText('kpiHazardous', hazardous);
  setText('kpiMissing',   missing);
  setText('kpiAvgPM',    avgPM);

  // Trigger alert if any hazardous zones
  if (hazardous > 0) {
    const zones = [...new Set(readings.filter(r => r.level === 'Hazardous').map(r => r.locality || 'Unknown'))];
    showAlert(`⚠️ HAZARDOUS air quality detected in: ${zones.join(', ')}`);
  }
}

function setText(cardId, val) {
  document.getElementById(cardId).querySelector('.kpi-value').textContent = val;
}

function showAlert(msg) {
  document.getElementById('alertText').textContent = msg;
  document.getElementById('alertBanner').classList.remove('hidden');
}

// ─── Charts ───────────────────────────────────────────────────────────────────
function initCharts() {
  Chart.defaults.color = '#8b96b0';
  Chart.defaults.font.family = "'Inter', sans-serif";

  // Bar — latest PM per locality
  const ctxBar = document.getElementById('chartBar').getContext('2d');
  charts.bar = new Chart(ctxBar, {
    type: 'bar',
    data: { labels: [], datasets: [{ label: 'PM2.5 (µg/m³)', data: [], backgroundColor: [], borderRadius: 6, borderSkipped: false }] },
    options: {
      responsive: true, maintainAspectRatio: true,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.raw} µg/m³` } } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { maxRotation: 45 } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, min: 0, max: 500,
          title: { display: true, text: 'µg/m³', color: '#8b96b0' } }
      }
    }
  });

  // Doughnut — level distribution
  const ctxDough = document.getElementById('chartDoughnut').getContext('2d');
  charts.doughnut = new Chart(ctxDough, {
    type: 'doughnut',
    data: { labels: VALID_LEVELS, datasets: [{ data: new Array(VALID_LEVELS.length).fill(0), backgroundColor: Object.values(LEVEL_COLORS), borderWidth: 2, borderColor: '#111827' }] },
    options: { responsive: true, maintainAspectRatio: true, plugins: { legend: { position: 'right', labels: { boxWidth: 12, padding: 12 } } } }
  });

  // Line — timeline
  const ctxLine = document.getElementById('chartLine').getContext('2d');
  charts.line = new Chart(ctxLine, {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: {
      responsive: true, maintainAspectRatio: true,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', labels: { boxWidth: 12 } } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { maxTicksLimit: 10, maxRotation: 30 } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, min: 0, title: { display: true, text: 'µg/m³', color: '#8b96b0' } }
      }
    }
  });
}

function updateCharts(readings) {
  // Bar — latest reading per locality (skip null pm_value)
  const latestMap = {};
  readings.filter(r => r.pm_value !== null && r.locality).forEach(r => {
    const existing = latestMap[r.locality];
    if (!existing || new Date(r.recorded_at) > new Date(existing.recorded_at)) {
      latestMap[r.locality] = r;
    }
  });
  const barLocalities = Object.keys(latestMap).sort();
  charts.bar.data.labels = barLocalities;
  charts.bar.data.datasets[0].data = barLocalities.map(l => latestMap[l].pm_value);
  charts.bar.data.datasets[0].backgroundColor = barLocalities.map(l => LEVEL_COLORS[latestMap[l].level] + 'cc');
  charts.bar.update();

  // Doughnut — count by level
  const levelCounts = {};
  VALID_LEVELS.forEach(l => levelCounts[l] = 0);
  readings.forEach(r => { if (levelCounts[r.level] !== undefined) levelCounts[r.level]++; });
  charts.doughnut.data.datasets[0].data = VALID_LEVELS.map(l => levelCounts[l]);
  charts.doughnut.update();

  // Line — timeline by locality (top 5 by reading count)
  const sorted = readings.slice().sort((a,b) => new Date(a.recorded_at) - new Date(b.recorded_at));
  const localityReadings = {};
  sorted.filter(r => r.pm_value !== null && r.locality).forEach(r => {
    if (!localityReadings[r.locality]) localityReadings[r.locality] = [];
    localityReadings[r.locality].push(r);
  });
  const top5 = Object.entries(localityReadings)
    .sort((a,b) => b[1].length - a[1].length)
    .slice(0, 5).map(([k]) => k);

  const allDates = [...new Set(sorted.map(r => r.recorded_at.slice(0,10)))].sort();
  charts.line.data.labels = allDates;
  charts.line.data.datasets = top5.map((loc, i) => {
    const colorList = ['#6366f1','#06b6d4','#22c55e','#f97316','#9333ea'];
    const dataByDate = {};
    (localityReadings[loc] || []).forEach(r => {
      const d = r.recorded_at.slice(0,10);
      if (!dataByDate[d]) dataByDate[d] = [];
      dataByDate[d].push(r.pm_value);
    });
    return {
      label: loc,
      data: allDates.map(d => { const vals = dataByDate[d]; return vals ? vals.reduce((a,b)=>a+b,0)/vals.length : null; }),
      borderColor: colorList[i], backgroundColor: colorList[i]+'22',
      tension: 0.4, fill: true, spanGaps: true,
      pointRadius: 3, pointHoverRadius: 6
    };
  });
  charts.line.update();
}

// ─── Table ────────────────────────────────────────────────────────────────────
function renderTable(readings) {
  const loading = document.getElementById('stateLoading');
  const empty   = document.getElementById('stateEmpty');
  const errBox  = document.getElementById('stateError');
  const wrap    = document.getElementById('tableWrap');

  loading.classList.add('hidden');
  errBox.classList.add('hidden');

  document.getElementById('tableCount').textContent = `${readings.length} record${readings.length !== 1 ? 's' : ''}`;

  if (readings.length === 0) {
    empty.classList.remove('hidden');
    wrap.classList.add('hidden');
    return;
  }
  empty.classList.add('hidden');
  wrap.classList.remove('hidden');

  const tbody = document.getElementById('readingsBody');
  tbody.innerHTML = '';

  readings.forEach(r => {
    const tr = document.createElement('tr');
    const pm = r.pm_value;
    const pct = pm !== null ? Math.min(100, (pm / 500) * 100).toFixed(1) : 0;
    const pmColor = LEVEL_COLORS[r.level];
    const isOrphan = !r.locality || r.locality.trim() === '';

    tr.innerHTML = `
      <td class="mono">${r.reading_id}</td>
      <td>${isOrphan
        ? `<span class="orphan-badge">⚠ orphan</span> DEV:${r.device_id}`
        : escHtml(r.locality)
      }</td>
      <td>
        ${pm === null
          ? `<span class="missing-val">No data</span>`
          : `<div class="pm-bar">
               <span class="pm-val" style="color:${pmColor}">${pm}</span>
               <div class="pm-track"><div class="pm-fill" style="width:${pct}%;background:${pmColor}"></div></div>
             </div>`
        }
      </td>
      <td><span class="level-badge ${LEVEL_CSS[r.level]}">${LEVEL_ICONS[r.level]} ${r.level}</span></td>
      <td class="mono">${formatDt(r.recorded_at)}</td>
      <td class="mono">${r.device_id}</td>
      <td>
        <button class="btn-ghost btn-sm" data-edit="${r.reading_id}">✏ Edit</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-edit]').forEach(btn => {
    btn.addEventListener('click', () => openEditModal(btn.dataset.edit));
  });
}

// ─── Add Reading ──────────────────────────────────────────────────────────────
document.getElementById('formAdd').addEventListener('submit', e => {
  e.preventDefault();
  clearFieldErrors(['locality','pm_value','level','device_id','recorded_at'], 'err-');
  const pmRaw = document.getElementById('fPm').value.trim();
  const data = {
    locality:    document.getElementById('fLocality').value,
    pm_value:    pmRaw === '' ? null : parseFloat(pmRaw),
    level:       document.getElementById('fLevel').value,
    device_id:   document.getElementById('fDevice').value,
    recorded_at: toISO(document.getElementById('fTime').value)
  };

  const result = createReading(data);
  const msg = document.getElementById('formMsg');

  if (!result.ok) {
    msg.textContent = result.body.message;
    msg.className = 'form-msg error';
    if (result.body.fields) {
      Object.entries(result.body.fields).forEach(([field, text]) => {
        const el = document.getElementById(`err-${field}`);
        if (el) el.textContent = text;
      });
    }
    return;
  }
  msg.textContent = `✓ Reading ${result.body.reading_id} created.`;
  msg.className = 'form-msg success';
  e.target.reset();
  applyFilters();
  renderAll();
});

// ─── Edit Modal ───────────────────────────────────────────────────────────────
function openEditModal(id) {
  _editingId = id;
  // Find record from all readings in store
  const result = listReadings();
  const record = result.body.results.find(r => r.reading_id === id);
  if (!record) return;

  document.getElementById('modalId').textContent = `— ${id}`;
  document.getElementById('ePm_locality').value    = record.locality;
  document.getElementById('ePm_value').value       = record.pm_value ?? '';
  document.getElementById('ePm_level').value       = record.level;
  document.getElementById('ePm_device_id').value   = record.device_id;
  document.getElementById('ePm_recorded_at').value = toLocalDatetime(record.recorded_at);
  clearFieldErrors(['locality','pm_value','level','device_id','recorded_at'], 'eErr-');
  document.getElementById('editMsg').textContent   = '';
  document.getElementById('modalOverlay').classList.remove('hidden');
}

document.getElementById('modalClose').addEventListener('click', () => {
  document.getElementById('modalOverlay').classList.add('hidden');
});
document.getElementById('modalOverlay').addEventListener('click', e => {
  if (e.target === document.getElementById('modalOverlay')) document.getElementById('modalOverlay').classList.add('hidden');
});

document.getElementById('formEdit').addEventListener('submit', e => {
  e.preventDefault();
  clearFieldErrors(['locality','pm_value','level','device_id','recorded_at'], 'eErr-');
  const pmRaw = document.getElementById('ePm_value').value.trim();
  const data = {
    locality:    document.getElementById('ePm_locality').value,
    pm_value:    pmRaw === '' ? null : parseFloat(pmRaw),
    level:       document.getElementById('ePm_level').value,
    device_id:   document.getElementById('ePm_device_id').value,
    recorded_at: toISO(document.getElementById('ePm_recorded_at').value)
  };

  const result = updateReading(_editingId, data);
  const msg = document.getElementById('editMsg');
  if (!result.ok) {
    msg.textContent = result.body.message;
    msg.className = 'form-msg error';
    if (result.body.fields) {
      Object.entries(result.body.fields).forEach(([field, text]) => {
        const el = document.getElementById(`eErr-${field}`);
        if (el) el.textContent = text;
      });
    }
    return;
  }
  msg.textContent = '✓ Updated successfully.';
  msg.className = 'form-msg success';
  setTimeout(() => document.getElementById('modalOverlay').classList.add('hidden'), 900);
  applyFilters(); renderAll();
});

// ─── CSV Export ───────────────────────────────────────────────────────────────
document.getElementById('btnExport').addEventListener('click', () => {
  const headers = ['reading_id','locality','pm_value','level','recorded_at','device_id'];
  const rows = filteredReadings.map(r => headers.map(h => JSON.stringify(r[h] ?? '')).join(','));
  const csv = [headers.join(','), ...rows].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `airwatch_readings_${Date.now()}.csv`;
  a.click();
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
function renderAll() {
  renderKPIs(filteredReadings);
  renderTable(filteredReadings);
  updateCharts(filteredReadings);
  document.getElementById('lastUpdated').textContent = new Date().toLocaleTimeString('en-IN');
}

function formatDt(iso) {
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
}

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function clearFieldErrors(fields, prefix) {
  fields.forEach(f => {
    const el = document.getElementById(`${prefix}${f}`);
    if (el) el.textContent = '';
  });
}

// ─── Kick off ─────────────────────────────────────────────────────────────────
boot();
