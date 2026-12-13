// Minimal Wavefront .obj reader. It keeps `v` (positions) and `f` (faces),
// accepts "v", "v/vt", "v//vn" and "v/vt/vn" corners and negative indices,
// and splits polygons into a fan of triangles. Normals in the file are
// ignored: the engine works its own out so every model is lit the same way.
import { Part, buildMesh } from './geometry.js';

export function parseOBJ(text) {
  const verts = [];
  const faces = [];
  const lines = text.split(/\r?\n/);
  for (let raw of lines) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      const x = +parts[1], y = +parts[2], z = +parts[3];
      if ([x, y, z].some((n) => !Number.isFinite(n))) throw new Error('Verteks rusak: ' + line.slice(0, 40));
      verts.push([x, y, z]);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const ids = parts.slice(1).map((tok) => {
        const n = parseInt(tok.split('/')[0], 10);
        if (!Number.isFinite(n) || n === 0) throw new Error('Face rusak: ' + line.slice(0, 40));
        return n < 0 ? verts.length + n : n - 1;
      });
      faces.push(ids);
    }
  }
  if (!verts.length || !faces.length) throw new Error('Tidak ada verteks atau face di file ini');
  for (const f of faces) for (const i of f) {
    if (i < 0 || i >= verts.length) throw new Error('Ada face yang menunjuk verteks yang tidak ada');
  }
  return { verts, faces };
}

export function meshFromOBJ(text, material = { name: 'model', tones: [] }, opts = {}) {
  const { verts, faces } = parseOBJ(text);
  const p = new Part(0);
  for (const [x, y, z] of verts) p.vert(x, y, z);
  for (const f of faces) p.poly(f);
  return buildMesh([p], [material], opts);
}
