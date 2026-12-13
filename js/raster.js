// The engine. No canvas and no DOM in here: it fills a grid of character
// cells, so it also runs in Node for the tests.
//
// Pipeline for one frame:
//   1. model -> world      rotate every corner with the 3x3 matrix R
//   2. world -> camera     push the object `dist` units in front of the eye
//   3. camera -> screen    perspective divide: x' = F * x / z, y' = F * y / z
//   4. rasterise           each triangle covers some cell centres; the
//                          z-buffer keeps the nearest one per cell
//   5. shade               light . normal -> brightness -> a character

import { transformAll } from './math.js';
import { C } from './objects.js';

export const MODES = ['points', 'wire', 'depth', 'normals', 'shade'];

export const RAMPS = {
  classic: ' .:-=+*#%@',
  donut: '.,-~:;=!*#$@',
  blocks: ' ░▒▓█',
  dense: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  binary: ' .01',
};

const COLORS = [];
export function colorId(c) {
  let i = COLORS.indexOf(c);
  if (i < 0) { COLORS.push(c); i = COLORS.length - 1; }
  return i;
}
export const colorList = () => COLORS;

const DEPTH_TONES = [C.mist, C.lettuce, C.yellow, C.cream];

export function createFrame(cols, rows) {
  const n = cols * rows;
  return {
    cols, rows,
    glyph: new Uint16Array(n),
    color: new Uint8Array(n),
    zbuf: new Float32Array(n),
    nbuf: new Float32Array(n * 3),
    mbuf: new Int16Array(n),
    stats: { tris: 0, culled: 0, drawn: 0 },
  };
}

// scratch buffers reused between frames
let tp = null, tn = null, tq = null;
function scratch(mesh) {
  if (!tp || tp.length < mesh.pos.length) {
    tp = new Float32Array(mesh.pos.length);
    tn = new Float32Array(mesh.pos.length);
  }
  if (!tq || tq.length < mesh.points.length) tq = new Float32Array(mesh.points.length);
}

// s: { R, dist, fov, light:[x,y,z], mode, ramp, cull, smooth, xray, cw, ch }
export function render(frame, mesh, s) {
  const { cols, rows, glyph, zbuf } = frame;
  glyph.fill(32);
  zbuf.fill(0);
  frame.mbuf.fill(-1);
  frame.stats = { tris: mesh.triCount, culled: 0, drawn: 0 };

  const W = cols * s.cw, H = rows * s.ch;
  const F = (1 / Math.tan(((s.fov * Math.PI) / 180) / 2)) * (Math.min(W, H) / 2);
  const cam = { W, H, F, cx: W / 2, cy: H / 2 };

  scratch(mesh);
  transformAll(s.R, mesh.pos, tp);
  transformAll(s.R, s.smooth ? mesh.smooth : mesh.flat, tn);
  for (let i = 2; i < mesh.pos.length; i += 3) tp[i] += s.dist;

  if (s.mode === 'points') {
    drawPoints(frame, mesh, s, cam);
  } else {
    rasterise(frame, mesh, s, cam);
    if (s.mode === 'wire') drawWire(frame, mesh, s, cam);
    else if (s.mode === 'depth') shadeDepth(frame, s);
    else if (s.mode === 'normals') shadeNormals(frame, s, cam);
    else shadeLight(frame, mesh, s, cam);
  }
  let drawn = 0;
  for (let i = 0; i < glyph.length; i++) if (glyph[i] !== 32) drawn++;
  frame.stats.drawn = drawn;
  return frame;
}

function rasterise(frame, mesh, s, cam) {
  const { cols, rows, zbuf, nbuf, mbuf } = frame;
  const { F, cx, cy } = cam;
  const cw = s.cw, ch = s.ch;
  const nt = mesh.triCount;
  const mat = mesh.mat;
  let culled = 0;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const x0 = tp[o], y0 = tp[o + 1], z0 = tp[o + 2];
    const x1 = tp[o + 3], y1 = tp[o + 4], z1 = tp[o + 5];
    const x2 = tp[o + 6], y2 = tp[o + 7], z2 = tp[o + 8];
    if (z0 < 0.05 || z1 < 0.05 || z2 < 0.05) { culled++; continue; }

    if (s.cull) {
      // face normal . vector from eye to face. Positive means it faces away.
      const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
      const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * x0 + ny * y0 + nz * z0 >= 0) { culled++; continue; }
    }

    const iz0 = 1 / z0, iz1 = 1 / z1, iz2 = 1 / z2;
    const sx0 = cx + F * x0 * iz0, sy0 = cy - F * y0 * iz0;
    const sx1 = cx + F * x1 * iz1, sy1 = cy - F * y1 * iz1;
    const sx2 = cx + F * x2 * iz2, sy2 = cy - F * y2 * iz2;
    const area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area) < 1e-9) continue;
    const inv = 1 / area;

    const minX = Math.min(sx0, sx1, sx2), maxX = Math.max(sx0, sx1, sx2);
    const minY = Math.min(sy0, sy1, sy2), maxY = Math.max(sy0, sy1, sy2);
    const c0 = Math.max(0, Math.ceil(minX / cw - 0.5));
    const c1 = Math.min(cols - 1, Math.floor(maxX / cw - 0.5));
    const r0 = Math.max(0, Math.ceil(minY / ch - 0.5));
    const r1 = Math.min(rows - 1, Math.floor(maxY / ch - 0.5));
    if (c0 > c1 || r0 > r1) continue;

    const nx0 = tn[o], ny0 = tn[o + 1], nz0 = tn[o + 2];
    const nx1 = tn[o + 3], ny1 = tn[o + 4], nz1 = tn[o + 5];
    const nx2 = tn[o + 6], ny2 = tn[o + 7], nz2 = tn[o + 8];
    const m = mat[t];

    for (let r = r0; r <= r1; r++) {
      const py = (r + 0.5) * ch;
      for (let c = c0; c <= c1; c++) {
        const px = (c + 0.5) * cw;
        const w0 = ((sx2 - sx1) * (py - sy1) - (sy2 - sy1) * (px - sx1)) * inv;
        if (w0 < -1e-6) continue;
        const w1 = ((sx0 - sx2) * (py - sy2) - (sy0 - sy2) * (px - sx2)) * inv;
        if (w1 < -1e-6) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < -1e-6) continue;
        // 1/z is linear across the screen, z itself is not
        const iz = w0 * iz0 + w1 * iz1 + w2 * iz2;
        const idx = r * cols + c;
        if (iz <= zbuf[idx]) continue;
        zbuf[idx] = iz;
        // perspective-correct normal: interpolate n/z, then divide by 1/z
        const a = w0 * iz0, b = w1 * iz1, d = w2 * iz2;
        let nx = a * nx0 + b * nx1 + d * nx2;
        let ny = a * ny0 + b * ny1 + d * ny2;
        let nz = a * nz0 + b * nz1 + d * nz2;
        const l = Math.hypot(nx, ny, nz) || 1;
        nbuf[idx * 3] = nx / l; nbuf[idx * 3 + 1] = ny / l; nbuf[idx * 3 + 2] = nz / l;
        mbuf[idx] = m;
      }
    }
  }
  frame.stats.culled = culled;
}

// normal of a covered cell, turned to face the camera (for open or
// inside-out models), plus the view ray through that cell
function cellNormal(frame, idx, cam, s, out) {
  const { cols } = frame;
  const c = idx % cols, r = (idx - c) / cols;
  let dx = ((c + 0.5) * s.cw - cam.cx) / cam.F;
  let dy = -((r + 0.5) * s.ch - cam.cy) / cam.F;
  let dz = 1;
  const dl = Math.hypot(dx, dy, dz);
  dx /= dl; dy /= dl; dz /= dl;
  let nx = frame.nbuf[idx * 3], ny = frame.nbuf[idx * 3 + 1], nz = frame.nbuf[idx * 3 + 2];
  if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
  out[0] = nx; out[1] = ny; out[2] = nz; out[3] = dx; out[4] = dy; out[5] = dz;
  return out;
}

export function lighting(nx, ny, nz, vx, vy, vz, L) {
  const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
  let hx = L[0] + vx, hy = L[1] + vy, hz = L[2] + vz;
  const hl = Math.hypot(hx, hy, hz) || 1;
  const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 28);
  return Math.min(1, 0.08 + 0.78 * diff + 0.45 * spec);
}

const tmp = new Float32Array(6);

function shadeLight(frame, mesh, s, cam) {
  const { glyph, color, mbuf } = frame;
  const ramp = s.ramp, n = ramp.length;
  const tones = mesh.materials.map((m) => m.tones.map(colorId));
  for (let idx = 0; idx < glyph.length; idx++) {
    const m = mbuf[idx];
    if (m < 0) continue;
    const v = cellNormal(frame, idx, cam, s, tmp);
    const lum = lighting(v[0], v[1], v[2], -v[3], -v[4], -v[5], s.light);
    glyph[idx] = ramp.charCodeAt(Math.min(n - 1, Math.floor(lum * n)));
    color[idx] = tones[m][lum < 0.34 ? 0 : lum < 0.68 ? 1 : 2];
  }
}

function shadeDepth(frame, s) {
  const { glyph, color, zbuf, mbuf } = frame;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < zbuf.length; i++) {
    if (mbuf[i] < 0) continue;
    if (zbuf[i] < lo) lo = zbuf[i];
    if (zbuf[i] > hi) hi = zbuf[i];
  }
  const span = hi - lo || 1;
  const ramp = s.ramp, n = ramp.length;
  const ids = DEPTH_TONES.map(colorId);
  for (let i = 0; i < zbuf.length; i++) {
    if (mbuf[i] < 0) continue;
    const t = (zbuf[i] - lo) / span; // 1 = nearest
    glyph[i] = ramp.charCodeAt(Math.min(n - 1, Math.floor((0.15 + 0.85 * t) * n)));
    color[i] = ids[Math.min(3, Math.floor(t * 4))];
  }
}

const AXIS = { px: C.orange, nx: C.yellow, py: C.lettuce, ny: C.mist, z: C.cream };

function shadeNormals(frame, s, cam) {
  const { glyph, color, mbuf } = frame;
  const ids = Object.fromEntries(Object.entries(AXIS).map(([k, v]) => [k, colorId(v)]));
  for (let idx = 0; idx < glyph.length; idx++) {
    if (mbuf[idx] < 0) continue;
    const v = cellNormal(frame, idx, cam, s, tmp);
    const nx = v[0], ny = v[1], nz = v[2];
    if (Math.hypot(nx, ny) < 0.38) {
      glyph[idx] = 111; // 'o' : looking straight at you
    } else {
      // draw the surface direction, which is the normal turned 90 degrees
      let a = (Math.atan2(ny, nx) * 180) / Math.PI + 90;
      a = ((a % 180) + 180) % 180;
      glyph[idx] = (a < 22.5 || a >= 157.5) ? 45 : a < 67.5 ? 47 : a < 112.5 ? 124 : 92;
    }
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    color[idx] = az >= ax && az >= ay ? ids.z : ax >= ay ? (nx > 0 ? ids.px : ids.nx) : (ny > 0 ? ids.py : ids.ny);
  }
}

function project(i, src, s, cam, out) {
  const x = src[i], y = src[i + 1], z = src[i + 2] + s.dist;
  const iz = 1 / z;
  out[0] = (cam.cx + cam.F * x * iz) / s.cw - 0.5;
  out[1] = (cam.cy - cam.F * y * iz) / s.ch - 0.5;
  out[2] = iz;
  return z > 0.05;
}

const pa = new Float32Array(3), pb = new Float32Array(3);

function drawWire(frame, mesh, s, cam) {
  const { cols, rows, glyph, color, zbuf, mbuf } = frame;
  transformAll(s.R, mesh.points, tq);
  // the solid pass only filled the z-buffer; wipe its marks
  const filled = mbuf.slice();
  mbuf.fill(-1);
  const front = colorId(C.cream), back = colorId(C.mist);
  const E = mesh.edges;
  for (let e = 0; e < E.length; e += 2) {
    if (!project(E[e] * 3, tq, s, cam, pa) || !project(E[e + 1] * 3, tq, s, cam, pb)) continue;
    const dc = pb[0] - pa[0], dr = pb[1] - pa[1];
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dc), Math.abs(dr))));
    let a = (Math.atan2(-dr * s.ch, dc * s.cw) * 180) / Math.PI;
    a = ((a % 180) + 180) % 180;
    const g = (a < 22.5 || a >= 157.5) ? 45 : a < 67.5 ? 47 : a < 112.5 ? 124 : 92;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const c = Math.round(pa[0] + dc * t), r = Math.round(pa[1] + dr * t);
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const idx = r * cols + c;
      const iz = pa[2] + (pb[2] - pa[2]) * t;
      const visible = filled[idx] < 0 || iz >= zbuf[idx] * 0.985;
      if (visible) {
        glyph[idx] = g; color[idx] = front; mbuf[idx] = 1;
      } else if (s.xray && mbuf[idx] < 0) {
        glyph[idx] = 46; color[idx] = back; mbuf[idx] = 0;
      }
    }
  }
}

function drawPoints(frame, mesh, s, cam) {
  const { cols, rows, glyph, color, zbuf } = frame;
  transformAll(s.R, mesh.points, tq);
  const P = mesh.points.length;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < P; i += 3) {
    const iz = 1 / (tq[i + 2] + s.dist);
    lo = Math.min(lo, iz); hi = Math.max(hi, iz);
  }
  const span = hi - lo || 1;
  const ids = DEPTH_TONES.map(colorId);
  const marks = [46, 111, 79, 64]; // . o O @
  for (let i = 0; i < P; i += 3) {
    if (!project(i, tq, s, cam, pa)) continue;
    const c = Math.round(pa[0]), r = Math.round(pa[1]);
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const idx = r * cols + c;
    if (pa[2] <= zbuf[idx]) continue;
    zbuf[idx] = pa[2];
    const t = Math.min(3, Math.floor(((pa[2] - lo) / span) * 4));
    glyph[idx] = marks[t];
    color[idx] = ids[t];
  }
}

export function frameToText(frame) {
  let out = '';
  for (let r = 0; r < frame.rows; r++) {
    let line = '';
    for (let c = 0; c < frame.cols; c++) line += String.fromCharCode(frame.glyph[r * frame.cols + c]);
    out += line.replace(/\s+$/, '') + '\n';
  }
  return out.replace(/^\n+|\n+$/g, '') + '\n';
}
