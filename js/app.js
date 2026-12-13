// Wires the page to the engine: input, the render loop and the live math.
import { identity, mul, rotX, rotY, orthonormalize, lightDir } from './math.js';
import { OBJECTS, getMesh, userMaterial, C } from './objects.js';
import { meshFromOBJ } from './obj.js';
import { createFrame, render, frameToText, RAMPS, MODES } from './raster.js';
import { Screen } from './screen.js';

const $ = (id) => document.getElementById(id);

const MODE_INFO = {
  points: ['titik', '<b>Tahap 1, verteks.</b> Setiap sudut diputar oleh matriks R, lalu dibagi dengan kedalamannya, z. Titik yang dekat dapat tanda lebih besar.'],
  wire: ['rangka', '<b>Tahap 2, sisi.</b> Garis di antara sudut yang sudah diproyeksikan. Z-buffer menyembunyikan garis yang ada di balik permukaan. Centang “tampilkan garis tersembunyi” untuk melihatnya sebagai titik-titik.'],
  depth: ['kedalaman', '<b>Tahap 3, z-buffer.</b> Tiap sel menyimpan 1/z terdekat dari semua segitiga di atasnya. Yang dekat rapat dan terang, yang jauh tipis dan biru.'],
  normals: ['normal', '<b>Tahap 4, normal.</b> Arah hadap tiap permukaan. Hurufnya mengikuti permukaan ( - / | \\ ), dan huruf o berarti permukaan itu menghadap lurus ke kamu.'],
  shade: ['cahaya', '<b>Tahap 5, cahaya.</b> Kecerahan = cahaya · normal ditambah sedikit kilau, lalu kecerahan memilih hurufnya. Geser cahayanya dan lihat hurufnya berubah.'],
};

const RAMP_NAMES = { classic: 'klasik', donut: 'donat', blocks: 'blok', dense: 'rapat', binary: 'biner' };

const ICONS = {
  donut: '<svg viewBox="0 0 50 50"><ellipse cx="25" cy="27" rx="21" ry="15" fill="#ee7302" stroke="#2b2840" stroke-width="2.5"/><ellipse cx="25" cy="25" rx="18" ry="11" fill="#f5b8c4" stroke="#2b2840" stroke-width="2"/><ellipse cx="25" cy="25" rx="6" ry="3.6" fill="#fbf1d9" stroke="#2b2840" stroke-width="2.5"/><path d="M14 20l2 1M33 18l1 2M36 27l2-1M17 30l1-2" stroke="#2b2840" stroke-width="2" stroke-linecap="round"/></svg>',
  cube: '<svg viewBox="0 0 50 50" stroke="#2b2840" stroke-width="2.5" stroke-linejoin="round"><path d="M25 6l17 9v20l-17 9-17-9V15z" fill="#e5a300"/><path d="M8 15l17 9 17-9" fill="none"/><path d="M25 24v20" /><path d="M25 24l17-9v20l-17 9z" fill="#ee7302"/></svg>',
  sphere: '<svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="19" fill="#a6af32" stroke="#2b2840" stroke-width="2.5"/><path d="M15 18c3-5 8-7 12-6" fill="none" stroke="#fbf1d9" stroke-width="3.5" stroke-linecap="round"/></svg>',
  knot: '<svg viewBox="0 0 50 50" fill="none" stroke-linecap="round"><path d="M25 8c10 0 14 10 8 17s-20 9-22 0 8-14 16-10 10 16 2 20-18-4-14-12" stroke="#2b2840" stroke-width="8"/><path d="M25 8c10 0 14 10 8 17s-20 9-22 0 8-14 16-10 10 16 2 20-18-4-14-12" stroke="#b81817" stroke-width="4"/></svg>',
  tree: '<svg viewBox="0 0 50 50" stroke="#2b2840" stroke-width="2.5" stroke-linejoin="round"><path d="M25 6l9 12h-4l8 11h-5l8 11H9l8-11h-5l8-11h-4z" fill="#607829"/><rect x="21" y="40" width="8" height="7" fill="#b81817"/><circle cx="20" cy="30" r="2" fill="#e5a300"/><circle cx="30" cy="22" r="2" fill="#ee7302"/><circle cx="31" cy="35" r="2" fill="#e5a300"/></svg>',
  mug: '<svg viewBox="0 0 50 50" stroke="#2b2840" stroke-width="2.5"><path d="M34 18c9-1 9 15 0 14" fill="none" stroke-width="4"/><path d="M9 12h26l-2 30H11z" fill="#9fb3f0"/><circle cx="22" cy="27" r="5" fill="#b81817"/><path d="M22 22l1-3" /></svg>',
  upload: '<svg viewBox="0 0 50 50" fill="none" stroke="#2b2840" stroke-width="2.5" stroke-linejoin="round"><path d="M8 15h34v25H8z" fill="#fbf1d9"/><path d="M8 15l17 13 17-13"/><path d="M25 3v12M20 8l5-5 5 5" stroke-linecap="round"/></svg>',
};

const state = {
  R: mul(rotX(0.42), rotY(-0.5)),
  dist: 2.7,
  fov: 55,
  az: -35,
  el: 35,
  light: lightDir(-35, 35),
  mode: 'shade',
  rampName: 'donut',
  ramp: RAMPS.donut,
  cull: true,
  smooth: true,
  xray: false,
  spin: true,
  size: 12,
  objectId: 'donut',
};

let mesh = null;
let frame = null;
const screen = new Screen($('screen'), C.blue);

// ---------------------------------------------------------- build the UI
function buildModes() {
  const box = $('modes');
  MODES.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'chain-tag';
    b.dataset.mode = m;
    b.innerHTML = `<span><span class="num">0${i + 1}</span><br><span class="word${MODE_INFO[m][0].length > 7 ? ' long' : ''}">${MODE_INFO[m][0]}</span></span>`;
    b.addEventListener('click', () => setMode(m));
    box.append(b);
  });
}

function buildRamps() {
  const box = $('ramps');
  for (const [key, label] of Object.entries(RAMP_NAMES)) {
    const b = document.createElement('button');
    b.className = 'ramp-btn';
    b.dataset.ramp = key;
    const sample = RAMPS[key].length > 12 ? RAMPS[key].slice(0, 6) + '…' + RAMPS[key].slice(-3) : RAMPS[key];
    b.innerHTML = `${label}<code></code>`;
    b.querySelector('code').textContent = sample;
    b.addEventListener('click', () => {
      state.rampName = key;
      state.ramp = RAMPS[key];
      $('ownRamp').value = '';
      syncRamps();
    });
    box.append(b);
  }
  $('ownRamp').addEventListener('input', (e) => {
    const v = [...new Set(e.target.value)].join('');
    if (v.length >= 2) {
      state.rampName = 'own';
      state.ramp = v;
    } else {
      state.rampName = 'donut';
      state.ramp = RAMPS.donut;
    }
    syncRamps();
  });
}

function buildDock() {
  const box = $('objects');
  for (const o of OBJECTS) {
    const b = document.createElement('button');
    b.className = 'dock-item';
    b.dataset.obj = o.id;
    b.innerHTML = `${ICONS[o.id]}<span>${o.label}</span>`;
    b.addEventListener('click', () => loadObject(o.id));
    box.append(b);
  }
  const up = document.createElement('button');
  up.className = 'dock-item upload';
  up.innerHTML = `${ICONS.upload}<span>.obj milikmu</span>`;
  up.addEventListener('click', () => $('objFile').click());
  box.append(up);
}

// ---------------------------------------------------------- state changes
function setMode(m) {
  state.mode = m;
  for (const b of document.querySelectorAll('.chain-tag')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  $('stepNote').innerHTML = MODE_INFO[m][1];
}

function syncRamps() {
  for (const b of document.querySelectorAll('.ramp-btn')) b.setAttribute('aria-pressed', String(b.dataset.ramp === state.rampName));
}

async function loadObject(id) {
  const def = OBJECTS.find((o) => o.id === id);
  try {
    mesh = await getMesh(id);
  } catch (err) {
    toast('Objek ini gagal dimuat');
    return;
  }
  state.objectId = id;
  showObject(def.label, def.note);
  for (const b of document.querySelectorAll('.dock-item')) b.setAttribute('aria-pressed', String(b.dataset.obj === id));
}

function showObject(label, note) {
  const title = label.replace(' .obj', '');
  $('objTagName').textContent = title.toLowerCase();
  $('stageTitle').textContent = title;
  $('triChip').textContent = `${mesh.triCount.toLocaleString('id')} segitiga`;
  $('triChip').title = note;
}

function loadUserOBJ(file) {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) { toast('File ini lebih dari 8 MB'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const m = meshFromOBJ(String(reader.result), userMaterial());
      if (m.triCount > 120000) { toast('Segitiganya terlalu banyak untuk huruf'); return; }
      mesh = m;
      state.objectId = 'user';
      const name = file.name.replace(/\.obj$/i, '').slice(0, 18) || 'model';
      showObject(name, 'File milikmu');
      for (const b of document.querySelectorAll('.dock-item')) b.setAttribute('aria-pressed', String(b.classList.contains('upload')));
      toast(name + ' berhasil dimuat');
    } catch (err) {
      toast(err.message);
    }
  };
  reader.readAsText(file);
}

// ---------------------------------------------------------- controls
function bindSliders() {
  const az = $('az'), el = $('el'), fov = $('fov'), dist = $('dist'), size = $('size');
  const sync = () => {
    state.az = +az.value; state.el = +el.value;
    state.light = lightDir(state.az, state.el);
    state.fov = +fov.value;
    state.dist = +dist.value / 10;
    state.size = +size.value;
    $('azOut').textContent = `${state.az}°`;
    $('elOut').textContent = `${state.el}°`;
    $('fovOut').textContent = `${state.fov}°`;
    $('distOut').textContent = state.dist.toFixed(1);
    $('sizeOut').textContent = `${state.size}px`;
  };
  for (const s of [az, el, fov, dist, size]) s.addEventListener('input', sync);
  sync();
  state.syncSliders = sync;

  for (const id of ['cull', 'smooth', 'xray']) {
    $(id).addEventListener('change', (e) => { state[id] = e.target.checked; });
  }
  $('spinBtn').addEventListener('click', () => setSpin(!state.spin));
  $('resetBtn').addEventListener('click', () => {
    state.R = mul(rotX(0.42), rotY(-0.5));
    az.value = -35; el.value = 35; fov.value = 55; dist.value = 27;
    sync();
    setSpin(true);
  });
  $('copyBtn').addEventListener('click', copyText);
  $('pngBtn').addEventListener('click', savePNG);
  $('objFile').addEventListener('change', (e) => { loadUserOBJ(e.target.files[0]); e.target.value = ''; });
}

function setSpin(on) {
  state.spin = on;
  $('spinBtn').setAttribute('aria-pressed', String(on));
  $('spinLabel').textContent = on ? 'berhenti berputar' : 'putar lagi!';
}

// drag to turn, with a little momentum after you let go
const drag = { on: false, x: 0, y: 0, vx: 0, vy: 0, pointers: new Map(), pinch: 0 };
function bindPointer() {
  const cv = $('screen');
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    drag.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    drag.on = true; drag.x = e.clientX; drag.y = e.clientY; drag.vx = 0; drag.vy = 0;
    if (drag.pointers.size === 2) drag.pinch = pinchDist();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag.pointers.has(e.pointerId)) return;
    drag.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (drag.pointers.size === 2) {
      const d = pinchDist();
      if (drag.pinch) setDist(state.dist * (drag.pinch / d));
      drag.pinch = d;
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    turn(dx * 0.01, dy * 0.01);
    drag.vx = dx * 0.01; drag.vy = dy * 0.01;
  });
  const up = (e) => {
    drag.pointers.delete(e.pointerId);
    if (drag.pointers.size === 0) drag.on = false;
    drag.pinch = 0;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    setDist(state.dist * Math.exp(e.deltaY * 0.001));
  }, { passive: false });

  const wrap = $('screenWrap');
  wrap.addEventListener('dragover', (e) => { e.preventDefault(); wrap.classList.add('dragging'); });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('dragging'));
  wrap.addEventListener('drop', (e) => {
    e.preventDefault();
    wrap.classList.remove('dragging');
    loadUserOBJ(e.dataTransfer.files[0]);
  });
}
function pinchDist() {
  const [a, b] = [...drag.pointers.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
}
function setDist(d) {
  state.dist = Math.min(7, Math.max(2.2, d));
  $('dist').value = Math.round(state.dist * 10);
  $('distOut').textContent = state.dist.toFixed(1);
}

// Turning in world space: new R = Ry(dx) * Rx(dy) * R
function turn(yaw, pitch) {
  state.R = orthonormalize(mul(rotY(-yaw), mul(rotX(-pitch), state.R)));
}

// ---------------------------------------------------------- output
async function copyText() {
  if (!frame) return;
  const text = frameToText(frame);
  try {
    await navigator.clipboard.writeText(text);
    toast('Tersalin sebagai teks');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Tersalin sebagai teks');
  }
}

function savePNG() {
  $('screen').toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ascii-3d-${state.objectId}-${state.mode}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Gambar tersimpan');
  });
}

let toastTimer;
function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.append(t); }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}

// ---------------------------------------------------------- live math panel
const fmt = (v) => (v >= 0 ? ' ' : '') + v.toFixed(2);
function updateMath() {
  const m = state.R;
  $('matrix').innerHTML = m.map((v) => `<span>${fmt(v)}</span>`).join('');
  const f = 1 / Math.tan(((state.fov * Math.PI) / 180) / 2);
  $('fOut').textContent = f.toFixed(2);
  $('fOut2').textContent = f.toFixed(2);
  $('lOut').textContent = state.light.map((v) => v.toFixed(2)).join(', ');
  if (frame) {
    const s = frame.stats;
    $('statOut').textContent = `sel ${frame.cols}×${frame.rows} · digambar ${s.drawn} · dibuang ${s.culled} segitiga`;
  }
}

// ---------------------------------------------------------- loop
let last = performance.now(), fpsAvg = 60, mathTick = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsAvg += (1 / Math.max(dt, 1e-3) - fpsAvg) * 0.08;

  if (!drag.on) {
    if (Math.abs(drag.vx) + Math.abs(drag.vy) > 1e-4) {
      turn(drag.vx, drag.vy);
      drag.vx *= 0.93; drag.vy *= 0.93;
    } else if (state.spin) {
      turn(0.55 * dt, 0.22 * dt);
    }
  }

  if (screen.resize(state.size) || !frame) frame = createFrame(screen.cols, screen.rows);
  if (mesh) {
    render(frame, mesh, { ...state, cw: screen.cw, ch: screen.ch });
    screen.draw(frame);
  }

  mathTick += dt;
  if (mathTick > 0.15) {
    mathTick = 0;
    $('fps').textContent = Math.round(fpsAvg);
    updateMath();
  }
  requestAnimationFrame(loop);
}

async function start() {
  buildModes();
  buildRamps();
  buildDock();
  bindSliders();
  bindPointer();
  setMode('shade');
  syncRamps();
  if (window.matchMedia('(max-width: 560px)').matches) {
    $('size').value = 10;
    state.syncSliders();
  }
  try {
    await Promise.race([document.fonts.load('700 16px "JetBrains Mono"'), new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* fall back to the system monospace */ }
  await loadObject('donut');
  requestAnimationFrame(loop);
}

start();
