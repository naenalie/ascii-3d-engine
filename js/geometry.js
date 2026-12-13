// Mesh building. Every object, built here or loaded from an .obj file, ends
// up in the same shape:
//
//   points     Float32Array  unique corner positions (for the POINTS step)
//   edges      Uint32Array   pairs of point indices (for the WIRE step)
//   pos        Float32Array  3 corners per triangle, xyz each
//   smooth     Float32Array  per-corner normals, averaged across soft edges
//   flat       Float32Array  per-corner normals, one per face
//   mat        Uint8Array    material index per triangle
//   materials  [{name, tones:[dark, mid, light]}]

// A part is a small indexed mesh with one material.
export class Part {
  constructor(material = 0) {
    this.v = [];
    this.t = [];
    this.e = [];
    this.material = material;
  }
  vert(x, y, z) {
    this.v.push(x, y, z);
    return this.v.length / 3 - 1;
  }
  tri(a, b, c) {
    this.t.push(a, b, c);
  }
  // Quads are split into two triangles, but only their four sides are kept
  // as edges, so the wireframe shows the real grid and not the diagonals.
  quad(a, b, c, d) {
    this.t.push(a, b, c, a, c, d);
    this.e.push(a, b, b, c, c, d, d, a);
  }
  poly(ids) {
    for (let i = 1; i + 1 < ids.length; i++) this.t.push(ids[0], ids[i], ids[i + 1]);
    for (let i = 0; i < ids.length; i++) this.e.push(ids[i], ids[(i + 1) % ids.length]);
  }
}

// Merge corners that sit on the same spot (seams, poles), drop triangles
// that collapsed, and turn the part inside out if its faces point inward.
export function weld(part, orient = true, eps = 1e-5) {
  const map = new Map();
  const remap = new Int32Array(part.v.length / 3);
  const v = [];
  for (let i = 0; i < remap.length; i++) {
    const x = part.v[i * 3], y = part.v[i * 3 + 1], z = part.v[i * 3 + 2];
    const key = `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = v.length / 3;
      v.push(x, y, z);
      map.set(key, id);
    }
    remap[i] = id;
  }
  const t = [];
  for (let i = 0; i < part.t.length; i += 3) {
    const a = remap[part.t[i]], b = remap[part.t[i + 1]], c = remap[part.t[i + 2]];
    if (a === b || b === c || a === c) continue;
    if (triArea(v, a, b, c) < 1e-12) continue;
    t.push(a, b, c);
  }
  const seen = new Set();
  const e = [];
  for (let i = 0; i < part.e.length; i += 2) {
    let a = remap[part.e[i]], b = remap[part.e[i + 1]];
    if (a === b) continue;
    if (a > b) [a, b] = [b, a];
    const key = a * 1e7 + b;
    if (seen.has(key)) continue;
    seen.add(key);
    e.push(a, b);
  }
  const out = new Part(part.material);
  out.v = v;
  out.t = t;
  out.e = e;
  if (orient && signedVolume(out) < 0) {
    for (let i = 0; i < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
  }
  return out;
}

function triArea(v, a, b, c) {
  const [nx, ny, nz] = faceCross(v, a, b, c);
  return Math.hypot(nx, ny, nz) / 2;
}

function faceCross(v, a, b, c) {
  const ax = v[a * 3], ay = v[a * 3 + 1], az = v[a * 3 + 2];
  const ux = v[b * 3] - ax, uy = v[b * 3 + 1] - ay, uz = v[b * 3 + 2] - az;
  const wx = v[c * 3] - ax, wy = v[c * 3 + 1] - ay, wz = v[c * 3 + 2] - az;
  return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
}

// Divergence theorem: sum of tetrahedra from the origin. Positive when the
// triangles wind counter-clockwise seen from outside (normals point out).
export function signedVolume(part) {
  const v = part.v, t = part.t;
  let vol = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    vol +=
      v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) -
      v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) +
      v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
  }
  return vol / 6;
}

// Join parts, centre them and scale so the whole object fits in a sphere of
// radius 1, then work out normals.
export function buildMesh(parts, materials, { crease = 50, orient = true } = {}) {
  const welded = parts.map((p) => weld(p, orient));
  const v = [], t = [], e = [], m = [];
  for (const p of welded) {
    const base = v.length / 3;
    v.push(...p.v);
    for (const i of p.t) t.push(i + base);
    for (const i of p.e) e.push(i + base);
    for (let i = 0; i < p.t.length; i += 3) m.push(p.material);
  }
  // fit into the unit sphere
  let minx = Infinity, miny = Infinity, minz = Infinity, maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
  for (let i = 0; i < v.length; i += 3) {
    minx = Math.min(minx, v[i]); maxx = Math.max(maxx, v[i]);
    miny = Math.min(miny, v[i + 1]); maxy = Math.max(maxy, v[i + 1]);
    minz = Math.min(minz, v[i + 2]); maxz = Math.max(maxz, v[i + 2]);
  }
  const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, cz = (minz + maxz) / 2;
  let r = 0;
  for (let i = 0; i < v.length; i += 3) {
    r = Math.max(r, Math.hypot(v[i] - cx, v[i + 1] - cy, v[i + 2] - cz));
  }
  const s = r > 0 ? 1 / r : 1;
  for (let i = 0; i < v.length; i += 3) {
    v[i] = (v[i] - cx) * s;
    v[i + 1] = (v[i + 1] - cy) * s;
    v[i + 2] = (v[i + 2] - cz) * s;
  }
  return expand(v, t, e, m, materials, crease);
}

// Turn the indexed mesh into three corners per triangle, each with its own
// normal. A corner averages the faces around it whose angle to its own face
// is under `crease` degrees, so a cube keeps sharp edges and a sphere stays
// round.
function expand(v, t, e, m, materials, creaseDeg) {
  const nt = t.length / 3;
  const fn = new Float32Array(nt * 3); // area-weighted face normals
  const fu = new Float32Array(nt * 3); // unit face normals
  for (let i = 0; i < nt; i++) {
    const [x, y, z] = faceCross(v, t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
    fn[i * 3] = x; fn[i * 3 + 1] = y; fn[i * 3 + 2] = z;
    const l = Math.hypot(x, y, z) || 1;
    fu[i * 3] = x / l; fu[i * 3 + 1] = y / l; fu[i * 3 + 2] = z / l;
  }
  const around = Array.from({ length: v.length / 3 }, () => []);
  for (let i = 0; i < nt; i++) for (let k = 0; k < 3; k++) around[t[i * 3 + k]].push(i);
  const cosLimit = Math.cos((creaseDeg * Math.PI) / 180);
  const pos = new Float32Array(nt * 9);
  const smooth = new Float32Array(nt * 9);
  const flat = new Float32Array(nt * 9);
  for (let i = 0; i < nt; i++) {
    for (let k = 0; k < 3; k++) {
      const vi = t[i * 3 + k];
      const o = i * 9 + k * 3;
      pos[o] = v[vi * 3]; pos[o + 1] = v[vi * 3 + 1]; pos[o + 2] = v[vi * 3 + 2];
      flat[o] = fu[i * 3]; flat[o + 1] = fu[i * 3 + 1]; flat[o + 2] = fu[i * 3 + 2];
      let sx = 0, sy = 0, sz = 0;
      for (const j of around[vi]) {
        const d = fu[i * 3] * fu[j * 3] + fu[i * 3 + 1] * fu[j * 3 + 1] + fu[i * 3 + 2] * fu[j * 3 + 2];
        if (d >= cosLimit) { sx += fn[j * 3]; sy += fn[j * 3 + 1]; sz += fn[j * 3 + 2]; }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      smooth[o] = sx / l; smooth[o + 1] = sy / l; smooth[o + 2] = sz / l;
    }
  }
  return {
    points: new Float32Array(v),
    edges: new Uint32Array(e),
    pos,
    smooth,
    flat,
    mat: new Uint8Array(m),
    materials,
    triCount: nt,
  };
}

// ---------------------------------------------------------------- shapes

// Spin a 2D profile [[radius, height], ...] around the Y axis.
export function lathe(profile, segments, material = 0, { closed = false } = {}) {
  const p = new Part(material);
  const rows = profile.length;
  const ids = [];
  for (let k = 0; k < rows; k++) {
    const [r, y] = profile[k];
    const row = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      row.push(p.vert(r * Math.cos(a), y, r * Math.sin(a)));
    }
    ids.push(row);
  }
  const last = closed ? rows : rows - 1;
  for (let k = 0; k < last; k++) {
    const k2 = (k + 1) % rows;
    for (let i = 0; i < segments; i++) {
      const i2 = (i + 1) % segments;
      p.quad(ids[k][i], ids[k2][i], ids[k2][i2], ids[k][i2]);
    }
  }
  return p;
}

export function torusPart(R, r, seg = 48, ring = 22, material = 0) {
  const prof = [];
  for (let j = 0; j < ring; j++) {
    const a = (j / ring) * Math.PI * 2;
    prof.push([R + r * Math.cos(a), r * Math.sin(a)]);
  }
  return lathe(prof, seg, material, { closed: true });
}

export function spherePart(r, seg = 32, ring = 18, material = 0, cx = 0, cy = 0, cz = 0) {
  const prof = [];
  for (let j = 0; j <= ring; j++) {
    const a = -Math.PI / 2 + (j / ring) * Math.PI;
    prof.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  const p = lathe(prof, seg, material);
  for (let i = 0; i < p.v.length; i += 3) { p.v[i] += cx; p.v[i + 1] += cy; p.v[i + 2] += cz; }
  return p;
}

export function cubePart(s = 1, material = 0) {
  const p = new Part(material);
  const h = s / 2;
  const c = [
    [-h, -h, -h], [h, -h, -h], [h, h, -h], [-h, h, -h],
    [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h],
  ].map(([x, y, z]) => p.vert(x, y, z));
  p.quad(c[0], c[3], c[2], c[1]);
  p.quad(c[4], c[5], c[6], c[7]);
  p.quad(c[0], c[1], c[5], c[4]);
  p.quad(c[3], c[7], c[6], c[2]);
  p.quad(c[0], c[4], c[7], c[3]);
  p.quad(c[1], c[2], c[6], c[5]);
  return p;
}

// Tube around a (p, q) torus knot. The tube frame is carried along the
// curve by projection (a rotation-minimising frame), so it does not flip.
export function knotPart(pk = 2, qk = 3, seg = 220, ring = 12, tube = 0.32, material = 0) {
  const curve = (t) => {
    const r = 2 + Math.cos(qk * t);
    return [r * Math.cos(pk * t), r * Math.sin(pk * t), -Math.sin(qk * t)];
  };
  const P = [], T = [];
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const a = curve(t), b = curve(t + 1e-3);
    P.push(a);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d);
    T.push(d.map((x) => x / l));
  }
  const N = [];
  let n = cross(T[0], [0, 0, 1]);
  n = norm(n);
  for (let i = 0; i < seg; i++) {
    const t = T[i];
    const d = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
    n = norm([n[0] - d * t[0], n[1] - d * t[1], n[2] - d * t[2]]);
    N.push(n);
  }
  const p = new Part(material);
  const ids = [];
  for (let i = 0; i < seg; i++) {
    const b = cross(T[i], N[i]);
    const row = [];
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const c = Math.cos(a) * tube, s = Math.sin(a) * tube;
      row.push(p.vert(
        P[i][0] + N[i][0] * c + b[0] * s,
        P[i][1] + N[i][1] * c + b[1] * s,
        P[i][2] + N[i][2] * c + b[2] * s,
      ));
    }
    ids.push(row);
  }
  for (let i = 0; i < seg; i++) {
    const i2 = (i + 1) % seg;
    for (let j = 0; j < ring; j++) {
      const j2 = (j + 1) % ring;
      p.quad(ids[i][j], ids[i2][j], ids[i2][j2], ids[i][j2]);
    }
  }
  return p;
}

// A flat five-pointed star with thickness, facing +z.
export function starPart(outer, inner, depth, cx, cy, cz, material = 0) {
  const p = new Part(material);
  const front = [], back = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
    front.push(p.vert(x, y, cz + depth / 2));
    back.push(p.vert(x, y, cz - depth / 2));
  }
  const cf = p.vert(cx, cy, cz + depth);
  const cb = p.vert(cx, cy, cz - depth);
  for (let i = 0; i < 10; i++) {
    const i2 = (i + 1) % 10;
    p.tri(cf, front[i], front[i2]);
    p.tri(cb, back[i2], back[i]);
    p.quad(front[i], back[i], back[i2], front[i2]);
  }
  return p;
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

// Seeded random numbers so the tree looks the same on every visit.
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
