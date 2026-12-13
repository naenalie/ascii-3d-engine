import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { identity, mul, rotX, rotY, rotZ, det, orthonormalize, lightDir } from '../js/math.js';
import { Part, buildMesh, weld, signedVolume, cubePart, spherePart, torusPart } from '../js/geometry.js';
import { parseOBJ, meshFromOBJ } from '../js/obj.js';
import { OBJECTS } from '../js/objects.js';
import { createFrame, render, frameToText, RAMPS, MODES } from '../js/raster.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const apply = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const mat = { name: 't', tones: ['#000', '#111', '#222'] };
const base = (over = {}) => ({
  R: identity(), dist: 3, fov: 60, light: lightDir(0, 0), mode: 'shade', ramp: RAMPS.classic,
  cull: true, smooth: true, xray: false, cw: 8, ch: 16, ...over,
});

test('rotation matrices keep length and have determinant 1', () => {
  const m = mul(rotX(0.7), mul(rotY(-1.3), rotZ(2.1)));
  close(det(m), 1, 1e-12);
  const v = apply(m, [1, 2, 3]);
  close(Math.hypot(...v), Math.hypot(1, 2, 3), 1e-12);
});

test('rotY by 90 degrees turns +x into -z', () => {
  const [x, y, z] = apply(rotY(Math.PI / 2), [1, 0, 0]);
  close(x, 0, 1e-12); close(y, 0); close(z, -1, 1e-12);
});

test('orthonormalize repairs a drifted matrix', () => {
  let m = identity();
  for (let i = 0; i < 2000; i++) m = mul(rotX(0.013), mul(rotY(0.021), m)).map((v) => v * 1.0001);
  const fixed = orthonormalize(m);
  close(det(fixed), 1, 1e-9);
});

test('weld closes seams and turns inside-out parts the right way', () => {
  const p = cubePart(1);
  for (let i = 0; i < p.t.length; i += 3) [p.t[i + 1], p.t[i + 2]] = [p.t[i + 2], p.t[i + 1]];
  const w = weld(p);
  assert.equal(w.v.length / 3, 8);
  close(signedVolume(w), 1, 1e-9);
  const s = weld(spherePart(1, 24, 12));
  assert.ok(signedVolume(s) > 4.0 && signedVolume(s) < 4.19);
});

test('every built-in object is closed, outward and fits the unit sphere', async () => {
  for (const o of OBJECTS) {
    const mesh = o.id === 'mug'
      ? meshFromOBJ(fs.readFileSync(new URL('../assets/mug.obj', import.meta.url), 'utf8'), mat)
      : await o.build();
    assert.ok(mesh.triCount > 0, o.id);
    assert.equal(mesh.pos.length, mesh.triCount * 9);
    assert.equal(mesh.mat.length, mesh.triCount);
    let r = 0;
    for (let i = 0; i < mesh.points.length; i += 3) r = Math.max(r, Math.hypot(mesh.points[i], mesh.points[i + 1], mesh.points[i + 2]));
    assert.ok(r <= 1.0001 && r > 0.9, `${o.id} radius ${r}`);
    for (let i = 0; i < mesh.smooth.length; i += 3) close(Math.hypot(mesh.smooth[i], mesh.smooth[i + 1], mesh.smooth[i + 2]), 1, 1e-4);
    assert.ok(mesh.edges.length > 0, o.id);
  }
});

test('cube keeps sharp edges: each corner has three different normals', () => {
  const m = buildMesh([cubePart(1)], [mat]);
  const seen = new Set();
  for (let i = 0; i < m.smooth.length; i += 3) seen.add(m.smooth.slice(i, i + 3).map((v) => Math.round(v)).join());
  assert.equal(seen.size, 6);
});

test('OBJ reader handles quads, slashes and negative indices', () => {
  const { verts, faces } = parseOBJ(`# square
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
vt 0 0
f 1/1 2/1/1 3//1 -1
`);
  assert.equal(verts.length, 4);
  assert.deepEqual(faces[0], [0, 1, 2, 3]);
  assert.throws(() => parseOBJ('v 0 0 0\nf 1 2 3\n'), /verteks yang tidak ada/);
  assert.throws(() => parseOBJ('hello'), /Tidak ada verteks/);
});

test('a cube in front of the camera covers the middle cell', () => {
  const mesh = buildMesh([cubePart(1)], [mat]);
  const f = render(createFrame(40, 20), mesh, base());
  const mid = 10 * 40 + 20;
  assert.notEqual(f.glyph[mid], 32);
  assert.equal(f.glyph[0], 32);
  // facing us: only the front face survives back-face culling (5 faces x 2 triangles culled)
  assert.equal(f.stats.culled, 10);
});

test('z-buffer keeps the nearer of two overlapping objects', () => {
  const near = spherePart(0.3, 16, 8, 0, 0, 0, -1);
  const far = cubePart(2, 1);
  const mesh = buildMesh([far, near], [mat, { name: 'b', tones: ['#a', '#b', '#c'] }]);
  const f = render(createFrame(60, 30), mesh, base());
  // the ball (material 0) sits in front of the big cube (material 1)
  assert.equal(f.mbuf[15 * 60 + 30], 0);
  assert.equal(f.mbuf[11 * 60 + 22], 1);
});

test('light from the front makes a ball brightest in the middle', () => {
  const mesh = buildMesh([spherePart(1, 32, 16)], [mat]);
  const f = render(createFrame(60, 30), mesh, base({ ramp: '0123456789' }));
  const mid = String.fromCharCode(f.glyph[15 * 60 + 30]);
  assert.ok(+mid >= 8, `middle is ${mid}`);
});

test('every pipeline mode draws something', () => {
  const mesh = buildMesh([torusPart(1, 0.4, 24, 12)], [mat]);
  for (const mode of MODES) {
    const f = render(createFrame(60, 30), mesh, base({ mode, R: mul(rotX(0.8), rotY(0.4)) }));
    assert.ok(f.stats.drawn > 30, mode);
    assert.ok(frameToText(f).trim().length > 0);
  }
});
