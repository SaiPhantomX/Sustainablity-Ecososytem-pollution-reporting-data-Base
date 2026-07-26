/**
 * scene.js — AirWatch AR Scene
 * Task 3: Camera-clarity-driven 3D overlay
 *
 * Architecture:
 * - Data fetched ONCE on load, refreshed every 30s via setInterval (NEVER inside rAF)
 * - Three.js display objects created ONCE, updated in-place each frame
 * - Camera frame analysed for Laplacian variance (sharpness proxy for ArUco clarity)
 * - Clarity score 0–100 drives which level of detail is shown
 * - WebGL unavailable → 2D HTML fallback (same data, no info lost)
 */

import { seedStore, listReadings } from './api.js';

// ──────────────────────────────────────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────────────────────────────────────
const REFRESH_MS = 30_000;
const CLARITY_LOW  = 40;   // below this: summary only
const CLARITY_HIGH = 75;   // above this: full reading + history

const LEVEL_COLORS = {
  'Good':'#22c55e','Moderate':'#eab308','Unhealthy for SG':'#f97316',
  'Unhealthy':'#ef4444','Very Unhealthy':'#9333ea','Hazardous':'#dc2626'
};
const LEVEL_ICONS = {
  'Good':'🟢','Moderate':'🟡','Unhealthy for SG':'🟠',
  'Unhealthy':'🔴','Very Unhealthy':'🟣','Hazardous':'💀'
};

// ──────────────────────────────────────────────────────────────────────────────
// State (module-level, set once)
// ──────────────────────────────────────────────────────────────────────────────
let readings    = [];       // Loaded once, updated by interval
let activeDevice = null;    // Currently targeted device
let clarityScore = 0;       // 0–100, derived from camera analysis
let isWebGL      = true;
let videoStream  = null;

// Three.js objects (created once)
let renderer, scene, camera;
let panel3D       = null;   // The single floating panel group
let panelSprite   = null;   // Canvas-texture sprite
let particleSystem = null;

// Perf tracking
let frameCount   = 0;
let lastFpsTime  = performance.now();
let fps          = 0;
let objectCount  = 0;
let stressActive = false;
let stressLog    = [];

// Analysis canvas (created once, reused)
const analysisCanvas = document.createElement('canvas');
const analysisCtx    = analysisCanvas.getContext('2d');

// ──────────────────────────────────────────────────────────────────────────────
// Data lifecycle — fetch ONCE then setInterval
// ──────────────────────────────────────────────────────────────────────────────
async function loadData() {
  try {
    const res  = await fetch('../data/sample_readings.json');
    const data = await res.json();
    seedStore(data);
    readings = data;
  } catch {
    readings = [];
  }
  populateDeviceSelector();
  renderMarkerGrid();
  renderFallback2D();
}

function populateDeviceSelector() {
  const sel = document.getElementById('devSim');
  const devices = [...new Set(readings.map(r => r.device_id))].sort();
  devices.forEach(d => {
    const opt = document.createElement('option');
    opt.value = opt.textContent = d;
    sel.appendChild(opt);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Camera + Clarity Analysis
// ──────────────────────────────────────────────────────────────────────────────
document.getElementById('btnStartCamera').addEventListener('click', startCamera);

async function startCamera() {
  const errEl = document.getElementById('cameraError');
  errEl.classList.add('hidden');
  try {
    videoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    const video = document.getElementById('camVideo');
    video.srcObject = videoStream;
    await video.play();

    // Hide prompt, show scene
    document.getElementById('promptOverlay').classList.add('hidden');
    document.getElementById('sceneWrap').classList.remove('hidden');

    initThreeJS();
    startRenderLoop();
  } catch (err) {
    errEl.textContent = `Camera error: ${err.message}. Try the test panel below to simulate.`;
    errEl.classList.remove('hidden');
    // Still allow scene in simulation mode
    document.getElementById('promptOverlay').classList.add('hidden');
    document.getElementById('sceneWrap').classList.remove('hidden');
    initThreeJS();
    startRenderLoop();
  }
}

/**
 * Compute a sharpness score (Laplacian variance proxy) from the video frame.
 * High variance = sharp/clear image = high score.
 * Returns 0–100.
 */
function computeClarity(video) {
  if (!video.videoWidth) return 0;

  const W = 64, H = 36; // small sample for performance
  analysisCanvas.width  = W;
  analysisCanvas.height = H;
  analysisCtx.drawImage(video, 0, 0, W, H);

  let data;
  try { data = analysisCtx.getImageData(0, 0, W, H).data; }
  catch { return 0; }

  // Convert to greyscale
  const grey = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    grey[i] = 0.299 * data[i*4] + 0.587 * data[i*4+1] + 0.114 * data[i*4+2];
  }

  // Laplacian kernel [0,1,0,1,-4,1,0,1,0]
  let sum = 0, count = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const lap = -4 * grey[y*W+x] + grey[(y-1)*W+x] + grey[(y+1)*W+x] + grey[y*W+(x-1)] + grey[y*W+(x+1)];
      sum += lap * lap;
      count++;
    }
  }
  const variance = count ? sum / count : 0;

  // Also check contrast (if image is too dark/solid, no marker present)
  let min = 255, max = 0;
  for (let i = 0; i < grey.length; i++) { if (grey[i] < min) min = grey[i]; if (grey[i] > max) max = grey[i]; }
  const contrast = max - min;
  if (contrast < 30) return 0; // Likely cap or blank wall

  // Normalize: variance ~50 = very sharp; remap to 0–100
  const raw = Math.min(100, (variance / 60) * 100);
  return Math.round(raw);
}

// ──────────────────────────────────────────────────────────────────────────────
// Three.js Setup (objects created ONCE)
// ──────────────────────────────────────────────────────────────────────────────
function initThreeJS() {
  // Check WebGL
  const testCanvas = document.createElement('canvas');
  const gl = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
  if (!gl || document.getElementById('fallback2d').dataset.forced === '1') {
    isWebGL = false;
    document.getElementById('fallback2d').classList.remove('hidden');
    return;
  }

  const canvas = document.getElementById('threeCanvas');
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);

  scene  = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, canvas.offsetWidth / canvas.offsetHeight, 0.1, 100);
  camera.position.set(0, 0, 4);

  // Ambient light
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dir = new THREE.DirectionalLight(0x6366f1, 1.2);
  dir.position.set(2, 3, 4);
  scene.add(dir);

  // Create panel group ONCE
  panel3D = new THREE.Group();
  scene.add(panel3D);

  // Sprite panel — canvas texture, updated in-place
  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width  = 512;
  spriteCanvas.height = 256;
  const spriteTex = new THREE.CanvasTexture(spriteCanvas);
  const spriteMat = new THREE.SpriteMaterial({ map: spriteTex, transparent: true });
  panelSprite = new THREE.Sprite(spriteMat);
  panelSprite.scale.set(3.5, 1.75, 1);
  panelSprite.position.set(0, 0.8, 0);
  panel3D.add(panelSprite);

  // Store reference for updates
  panelSprite.userData.canvas = spriteCanvas;
  panelSprite.userData.tex    = spriteTex;

  // Wireframe marker placeholder (8x8 grid to simulate ArUco)
  const markerGeo = new THREE.PlaneGeometry(1, 1, 4, 4);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x6366f1, wireframe: true, transparent: true, opacity: 0.5 });
  const markerPlane = new THREE.Mesh(markerGeo, markerMat);
  markerPlane.position.set(0, -0.5, 0);
  markerPlane.userData.isMarker = true;
  panel3D.add(markerPlane);

  // Particle system (clarity feedback) — created once
  const particleCount = 100;
  const pGeo = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    positions[i*3]   = (Math.random() - 0.5) * 6;
    positions[i*3+1] = (Math.random() - 0.5) * 6;
    positions[i*3+2] = (Math.random() - 0.5) * 4;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({ color: 0x06b6d4, size: 0.05, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending });
  particleSystem = new THREE.Points(pGeo, pMat);
  scene.add(particleSystem);

  // HUD Reticle
  const reticleGeo = new THREE.RingGeometry(0.08, 0.1, 32);
  const reticleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
  const reticle = new THREE.Mesh(reticleGeo, reticleMat);
  reticle.position.set(0, 0, -2);
  camera.add(reticle);
  scene.add(camera); // Add camera to scene so children (reticle) render

  objectCount = scene.children.length + panel3D.children.length;

  // Parallax state
  window.mouseX = 0;
  window.mouseY = 0;
  window.addEventListener('mousemove', (e) => {
    window.mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    window.mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  // Gyro state (fallback for mobile VR feel)
  window.gyroX = 0;
  window.gyroY = 0;
  window.addEventListener('deviceorientation', (e) => {
    if (e.beta && e.gamma) {
      window.gyroY = (e.gamma / 90); // Left/Right
      window.gyroX = (e.beta - 90) / 90; // Up/Down (assuming holding phone vertically)
    }
  });

  window.addEventListener('resize', () => {
    renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);
    camera.aspect = canvas.offsetWidth / canvas.offsetHeight;
    camera.updateProjectionMatrix();
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Render loop — never fetches data here
// ──────────────────────────────────────────────────────────────────────────────
function startRenderLoop() {
  const video = document.getElementById('camVideo');

  function animate(now) {
    requestAnimationFrame(animate);

    // FPS counter
    frameCount++;
    if (now - lastFpsTime >= 1000) {
      fps = frameCount;
      frameCount = 0;
      lastFpsTime = now;
      document.getElementById('fpsPill').textContent = `${fps} FPS`;
      if (stressActive) stressLog.push(`t=${Math.round(now/1000)}s fps=${fps} objs=${objectCount}`);
    }

    // ── Clarity from camera (NOT from rAF fetch) ──
    if (videoStream) {
      clarityScore = computeClarity(video);
    }
    // Simulator override
    const simSlider = document.getElementById('claritySim');
    if (parseInt(simSlider.value) > 0) {
      clarityScore = parseInt(simSlider.value);
    }

    updateClarityUI(clarityScore);
    updateDeviceDetection(clarityScore);

    if (isWebGL && renderer) {
      // Update 3D scene based on clarity + active device
      updateScene(clarityScore, now);
      renderer.render(scene, camera);
    }
  }
  requestAnimationFrame(animate);
}

// ──────────────────────────────────────────────────────────────────────────────
// Clarity UI
// ──────────────────────────────────────────────────────────────────────────────
function updateClarityUI(score) {
  const bar  = document.getElementById('hudBar');
  const pct  = document.getElementById('hudPct');
  const pill = document.getElementById('clarityPill');
  const inst = document.getElementById('clarityInstruction');

  let color, pillClass, pillText, instText;
  if (score <= 0) {
    color = '#6b7280'; pillClass = 'clarity-none'; pillText = '📷 No Signal';
    instText = 'Point camera at a sensor node marker';
  } else if (score < CLARITY_LOW) {
    color = '#f97316'; pillClass = 'clarity-low'; pillText = `🟠 Low Clarity ${score}%`;
    instText = 'Move closer or improve lighting for full readings';
  } else if (score < CLARITY_HIGH) {
    color = '#eab308'; pillClass = 'clarity-med'; pillText = `🟡 Medium ${score}%`;
    instText = 'Hold steady — showing full reading';
  } else {
    color = '#22c55e'; pillClass = 'clarity-high'; pillText = `🟢 Clear ${score}%`;
    instText = 'Excellent — full reading with history';
  }

  bar.style.width      = `${score}%`;
  bar.style.background = color;
  pct.textContent      = `${score}%`;
  pill.className       = `clarity-pill ${pillClass}`;
  pill.textContent     = pillText;
  inst.textContent     = instText;
}

// ──────────────────────────────────────────────────────────────────────────────
// Device detection — called each rAF, but uses module-level data (no fetch)
// ──────────────────────────────────────────────────────────────────────────────
function updateDeviceDetection(score) {
  // If simulator dropdown has a selection, force that device
  const simDev = document.getElementById('devSim').value;
  if (simDev) { activeDevice = simDev; }
  else if (score <= 0) { activeDevice = null; }

  // Update HTML overlay panel
  const panel = document.getElementById('devicePanel');
  if (!activeDevice || score <= 0) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');

  // Get latest reading for this device
  const devReadings = readings
    .filter(r => r.device_id === activeDevice)
    .sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at));
  if (!devReadings.length) return;

  const latest = devReadings[0];
  const color  = LEVEL_COLORS[latest.level];
  const icon   = LEVEL_ICONS[latest.level];

  document.getElementById('dpDeviceId').textContent = activeDevice;
  document.getElementById('dpLocality').textContent  = latest.locality || '⚠ Unknown locality';
  document.getElementById('dpPmVal').textContent     = latest.pm_value !== null ? latest.pm_value : '—';
  document.getElementById('dpPmVal').style.color     = color;

  const lvlBadge = document.getElementById('dpLevel');
  lvlBadge.textContent      = `${icon} ${latest.level}`;
  lvlBadge.style.background = color + '22';
  lvlBadge.style.color      = color;
  lvlBadge.style.borderColor = color + '66';

  document.getElementById('dpTime').textContent = new Date(latest.recorded_at)
    .toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });

  // Signal bar — strength proportional to clarity
  const bars = Math.ceil((clarityScore / 100) * 5);
  const sig  = document.getElementById('dpSignal');
  sig.innerHTML = Array.from({length:5}, (_,i) => {
    const h = 4 + i * 3;
    const on = i < bars;
    return `<span style="height:${h}px;background:${on ? color : 'rgba(255,255,255,0.1)'}"></span>`;
  }).join('');

  // History — only at high clarity
  const histPanel = document.getElementById('dpHistory');
  if (score >= CLARITY_HIGH) {
    histPanel.classList.remove('hidden');
    const recent = devReadings.slice(0, 5);
    histPanel.innerHTML = `<h4>Recent readings</h4>` + recent.map(r =>
      `<div class="hist-item">
        <span>${new Date(r.recorded_at).toLocaleDateString('en-IN',{month:'short',day:'numeric'})}</span>
        <span style="color:${LEVEL_COLORS[r.level]}">${r.pm_value ?? '—'} µg/m³</span>
       </div>`
    ).join('');
  } else {
    histPanel.classList.add('hidden');
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Three.js scene update — objects updated in-place, not re-created
// ──────────────────────────────────────────────────────────────────────────────
function updateScene(score, now) {
  if (!panel3D) return;

  // Apply Camera Parallax / Gyro VR effect
  const targetCamX = (window.gyroY || window.mouseX) * 1.5;
  const targetCamY = -(window.gyroX || window.mouseY) * 1.5;
  camera.position.x += (targetCamX - camera.position.x) * 0.1;
  camera.position.y += (targetCamY - camera.position.y) * 0.1;
  camera.lookAt(0, 0, 0);

  // Animate reticle based on clarity
  const reticle = camera.children[0];
  if (reticle) {
    reticle.rotation.z = now * 0.001;
    const s = 1 + Math.sin(now * 0.005) * (score > 0 ? 0.05 : 0.2);
    reticle.scale.set(s, s, 1);
    reticle.material.color.setHex(score >= CLARITY_HIGH ? 0x22c55e : (score > 0 ? 0xeab308 : 0xffffff));
  }

  // Gentle rotation of whole panel
  panel3D.rotation.y = Math.sin(now * 0.0008) * 0.15;
  panel3D.rotation.x = Math.cos(now * 0.0005) * 0.05;

  // Particles — opacity and spread tied to clarity
  if (particleSystem) {
    const targetOpacity = score > 0 ? 0.3 + (score / 100) * 0.7 : 0.1;
    particleSystem.material.opacity += (targetOpacity - particleSystem.material.opacity) * 0.05;
    particleSystem.rotation.y = now * 0.0003;
    particleSystem.rotation.x = now * 0.0001;
  }

  // Sprite panel — update canvas texture in-place
  if (!activeDevice || score <= 0) {
    drawPanelCanvas(panelSprite.userData.canvas, null, 0);
  } else {
    const devReadings = readings
      .filter(r => r.device_id === activeDevice)
      .sort((a,b) => new Date(b.recorded_at) - new Date(a.recorded_at));
    drawPanelCanvas(panelSprite.userData.canvas, devReadings[0] || null, score);
  }
  panelSprite.userData.tex.needsUpdate = true;

  // Panel opacity — fade in with clarity
  const targetOpacity = score > 0 ? Math.min(1, score / 40) : 0;
  panelSprite.material.opacity += (targetOpacity - panelSprite.material.opacity) * 0.08;

  // Scale pulse on Hazardous
  const isHaz = activeDevice && readings.find(r => r.device_id === activeDevice)?.level === 'Hazardous';
  if (isHaz) {
    const pulse = 1 + Math.sin(now * 0.005) * 0.04;
    panel3D.scale.setScalar(pulse);
  } else {
    panel3D.scale.setScalar(1);
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Canvas texture drawing — panel content driven by clarity
// ──────────────────────────────────────────────────────────────────────────────
function drawPanelCanvas(canvas, reading, score) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Background
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, 'rgba(10,14,26,0.92)');
  grad.addColorStop(1, 'rgba(17,24,39,0.88)');
  ctx.fillStyle = grad;
  roundRect(ctx, 8, 8, W-16, H-16, 20);
  ctx.fill();

  // Border
  ctx.strokeStyle = reading ? (LEVEL_COLORS[reading.level] + '88') : 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (!reading || score <= 0) {
    ctx.fillStyle = 'rgba(139,150,176,0.8)';
    ctx.font = 'bold 22px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Point camera at sensor node', W/2, H/2);
    return;
  }

  const color = LEVEL_COLORS[reading.level];

  // Device ID (always shown)
  ctx.fillStyle = 'rgba(139,150,176,0.9)';
  ctx.font = '500 18px JetBrains Mono, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(reading.device_id, 24, 38);

  if (score < CLARITY_LOW) {
    // Low clarity: summary only
    ctx.fillStyle = '#f0f4ff';
    ctx.font = 'bold 28px Inter, sans-serif';
    ctx.fillText(reading.locality || '⚠ Unknown', 24, 80);
    ctx.fillStyle = color;
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.fillText(reading.level, 24, 120);
    ctx.fillStyle = 'rgba(249,115,22,0.8)';
    ctx.font = '500 16px Inter, sans-serif';
    ctx.fillText('▲ Improve camera clarity for full reading', 24, 165);
  } else {
    // Medium/High clarity: full reading
    ctx.fillStyle = '#f0f4ff';
    ctx.font = 'bold 26px Inter, sans-serif';
    ctx.fillText(reading.locality || '⚠ Unknown', 24, 76);

    // PM value
    ctx.fillStyle = color;
    ctx.font = 'bold 52px JetBrains Mono, monospace';
    ctx.fillText(reading.pm_value !== null ? reading.pm_value : '—', 24, 148);

    ctx.fillStyle = 'rgba(139,150,176,0.8)';
    ctx.font = '500 18px Inter, sans-serif';
    ctx.fillText('µg/m³  PM2.5', 24, 178);

    // Level badge
    ctx.fillStyle = color + 'cc';
    roundRect(ctx, W - 190, 24, 170, 36, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${LEVEL_ICONS[reading.level]} ${reading.level}`, W - 105, 47);
    ctx.textAlign = 'left';

    // Clarity bar at bottom
    const barW = W - 48;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(ctx, 24, H - 36, barW, 8, 4);
    ctx.fill();
    ctx.fillStyle = score >= CLARITY_HIGH ? '#22c55e' : '#eab308';
    roundRect(ctx, 24, H - 36, barW * (score/100), 8, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(139,150,176,0.7)';
    ctx.font = '500 14px Inter, sans-serif';
    ctx.fillText(`Camera clarity: ${score}%`, 24, H - 14);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ──────────────────────────────────────────────────────────────────────────────
// Marker Grid (bottom bar — click to select device)
// ──────────────────────────────────────────────────────────────────────────────
function renderMarkerGrid() {
  const grid = document.getElementById('markerGrid');
  grid.innerHTML = '';
  const devices = [...new Set(readings.map(r => r.device_id))].sort();
  devices.forEach(dev => {
    const r = readings.filter(x => x.device_id === dev).sort((a,b) => new Date(b.recorded_at) - new Date(a.recorded_at))[0];
    if (!r) return;
    const color = LEVEL_COLORS[r.level];
    const btn = document.createElement('button');
    btn.className = 'marker-btn';
    btn.textContent = `${dev} — ${r.locality || '?'}`;
    btn.style.color       = color;
    btn.style.borderColor = color + '66';
    btn.dataset.device = dev;
    btn.addEventListener('click', () => {
      activeDevice = dev;
      document.getElementById('devSim').value = dev;
      document.querySelectorAll('.marker-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
    grid.appendChild(btn);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// 2D Fallback — same information, no Three.js
// ──────────────────────────────────────────────────────────────────────────────
function renderFallback2D() {
  const cont = document.getElementById('fb-content');
  cont.innerHTML = '';
  const latest = {};
  readings.forEach(r => {
    if (!latest[r.device_id] || new Date(r.recorded_at) > new Date(latest[r.device_id].recorded_at)) {
      latest[r.device_id] = r;
    }
  });
  Object.values(latest).forEach(r => {
    const color = LEVEL_COLORS[r.level];
    const card = document.createElement('div');
    card.className = 'fb-card';
    card.innerHTML = `
      <div class="fb-loc">${r.locality || '⚠ Orphan device'}</div>
      <div class="fb-pm" style="color:${color}">${r.pm_value !== null ? r.pm_value : '—'}</div>
      <div class="fb-lvl">${LEVEL_ICONS[r.level]} ${r.level}</div>
      <div class="fb-dev">${r.device_id} · ${new Date(r.recorded_at).toLocaleDateString('en-IN')}</div>
    `;
    cont.appendChild(card);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// ArUco marker preview (Task 3 — printed marker)
// ──────────────────────────────────────────────────────────────────────────────
function drawSampleMarker() {
  const canvas = document.getElementById('markerCanvas');
  const ctx    = canvas.getContext('2d');
  const S = 120;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#000000';

  // Outer border
  ctx.fillRect(4, 4, S-8, S-8);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 10, S-20, S-20);
  ctx.fillStyle = '#000000';

  // Inner pattern for ArUco ID=0 (5x5 bit grid)
  const bits = [
    [1,0,1,0,1],
    [0,1,1,1,0],
    [1,1,0,1,1],
    [0,1,1,0,0],
    [1,0,0,1,1],
  ];
  const cell = (S - 28) / 5;
  bits.forEach((row, ry) => {
    row.forEach((bit, rx) => {
      if (bit) {
        ctx.fillRect(14 + rx * cell, 14 + ry * cell, cell-1, cell-1);
      }
    });
  });

  // Corner squares
  [[4,4],[S-20,4],[4,S-20]].forEach(([x,y]) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, 16, 16);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x+3, y+3, 10, 10);
    ctx.fillStyle = '#000';
    ctx.fillRect(x+5, y+5, 6, 6);
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Test Panel (Task 5)
// ──────────────────────────────────────────────────────────────────────────────
document.getElementById('claritySim').addEventListener('input', function() {
  document.getElementById('clarityVal').textContent = `${this.value}%`;
});

document.getElementById('devSim').addEventListener('change', function() {
  activeDevice = this.value || null;
});

document.getElementById('btnForce2D').addEventListener('click', () => {
  document.getElementById('fallback2d').dataset.forced = '1';
  document.getElementById('fallback2d').classList.remove('hidden');
  document.getElementById('threeCanvas').style.display = 'none';
  isWebGL = false;
});

document.getElementById('btnStressTest').addEventListener('click', async () => {
  const btn = document.getElementById('btnStressTest');
  const log = document.getElementById('stressLog');
  btn.disabled = true;
  btn.textContent = '⏳ Running 2-min test…';
  log.classList.remove('hidden');
  log.textContent = 'Stress test started…\n';
  stressActive = true;
  stressLog = [];

  setTimeout(() => {
    stressActive = false;
    btn.disabled = false;
    btn.textContent = 'Run 2-min Stress Test';
    log.textContent = stressLog.join('\n') +
      `\n\nDone. Avg FPS: ${(stressLog.reduce((s,l) => s + parseInt(l.match(/fps=(\d+)/)?.[1]||0), 0) / stressLog.length).toFixed(1)}`+
      `\nObject count: ${objectCount}`;
  }, 120_000);
});

// ──────────────────────────────────────────────────────────────────────────────
// Data refresh interval (NEVER inside rAF)
// ──────────────────────────────────────────────────────────────────────────────
setInterval(async () => {
  await loadData();
  renderMarkerGrid();
  renderFallback2D();
}, REFRESH_MS);

// ──────────────────────────────────────────────────────────────────────────────
// Boot
// ──────────────────────────────────────────────────────────────────────────────
drawSampleMarker();
await loadData();
