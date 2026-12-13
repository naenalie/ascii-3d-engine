// The objects you can pick. Each material has three tones: shadow, mid and
// lit. The renderer picks one from how bright a cell is, which gives the
// flat three-colour print look.
import {
  Part, buildMesh, lathe, torusPart, spherePart, cubePart, knotPart, starPart, rng,
} from './geometry.js';
import { meshFromOBJ } from './obj.js';

// Palette. The stage is a cobalt screen inside a sky-blue page, so every
// tone drawn on it has to be light enough to read there.
export const C = {
  blue: '#1c2f8c', // the screen itself
  red: '#ff5a4a',
  yellow: '#e8f57c', // lime label colour
  lettuce: '#9fd04a', // grass
  bean: '#5e8f2a',
  orange: '#ffa04d',
  cream: '#ffffff',
  mist: '#8ec5ff', // sky, for things in the back
  ink: '#111111',
};

const mat = (name, dark, mid, light) => ({ name, tones: [dark, mid, light] });

export const OBJECTS = [
  {
    id: 'donut',
    label: 'Donat',
    note: 'Torus: lingkaran yang diputar mengelilingi sebuah sumbu.',
    build: () => buildMesh([torusPart(1, 0.45, 56, 24, 0)], [mat('dough', C.orange, C.yellow, C.cream)]),
  },
  {
    id: 'cube',
    label: 'Kubus',
    note: 'Enam sisi datar. Tepi yang tajam tetap punya normalnya sendiri.',
    build: () => buildMesh([cubePart(1, 0)], [mat('box', C.lettuce, C.yellow, C.cream)]),
  },
  {
    id: 'sphere',
    label: 'Bola',
    note: 'Setengah lingkaran yang diputar di sumbu Y. Kedua kutubnya dilas rapat.',
    build: () => buildMesh([spherePart(1, 36, 20, 0)], [mat('ball', C.mist, C.lettuce, C.cream)]),
  },
  {
    id: 'knot',
    label: 'Simpul',
    note: 'Tabung yang ditarik sepanjang kurva simpul torus (2,3).',
    build: () => buildMesh([knotPart(2, 3, 240, 12, 0.36, 0)], [mat('knot', C.orange, C.orange, C.cream)]),
  },
  {
    id: 'tree',
    label: 'Pohon',
    note: 'Tiga kerucut, batang, bola hias, dan bintang: 33 bagian, satu z-buffer.',
    build: buildTree,
  },
  {
    id: 'mug',
    label: 'Mug .obj',
    note: 'Dimuat dari assets/mug.obj, file teks biasa berisi baris v dan f.',
    async: true,
    build: async () => {
      const res = await fetch('assets/mug.obj');
      if (!res.ok) throw new Error('mug.obj did not load');
      return meshFromOBJ(await res.text(), mat('mug', C.mist, C.yellow, C.cream));
    },
  },
];

export const userMaterial = () => mat('yours', C.orange, C.yellow, C.cream);

function buildTree() {
  const mats = [
    mat('needles', C.lettuce, C.lettuce, C.yellow),
    mat('trunk', C.orange, C.orange, C.orange),
    mat('orange bauble', C.orange, C.orange, C.cream),
    mat('gold bauble', C.yellow, C.yellow, C.cream),
    mat('star', C.yellow, C.cream, C.cream),
  ];
  const parts = [];
  const tiers = [
    [1.0, -0.55, 0.15],
    [0.8, -0.15, 0.55],
    [0.58, 0.25, 0.95],
  ];
  for (const [r, y0, y1] of tiers) {
    parts.push(lathe([[0, y0], [r, y0], [r * 0.9, y0 + 0.06], [0, y1]], 40, 0));
  }
  parts.push(lathe([[0, -0.95], [0.17, -0.95], [0.17, -0.5], [0, -0.5]], 16, 1));
  const rand = rng(7);
  for (let i = 0; i < 28; i++) {
    const tier = tiers[i % 3];
    const [r, y0, y1] = tier;
    const u = 0.15 + rand() * 0.55;
    const y = y0 + u * (y1 - y0);
    const rad = r * (1 - u) + 0.02;
    const a = rand() * Math.PI * 2;
    parts.push(spherePart(0.065, 10, 6, 2 + (i % 2), rad * Math.cos(a), y, rad * Math.sin(a)));
  }
  parts.push(starPart(0.2, 0.09, 0.08, 0, 1.08, 0, 4));
  return buildMesh(parts, mats);
}

const cache = new Map();
export async function getMesh(id) {
  if (cache.has(id)) return cache.get(id);
  const def = OBJECTS.find((o) => o.id === id);
  const mesh = await def.build();
  cache.set(id, mesh);
  return mesh;
}

export { Part };
