# ASCII 3D engine

A small 3D renderer written from scratch in plain JavaScript that draws with letters instead of pixels. No WebGL, no three.js, no libraries. Every frame goes through the same pipeline a real GPU runs, and the page lets you stop at each step to see what it does.

**Live:** https://naenalie.github.io/ascii-3d-engine/

![ASCII 3D engine](docs/screenshot.png)

I built it for my Computer Graphics class (Grafika Komputer) to make the textbook steps visible: you can watch the rotation matrix change while you drag, flip between the depth buffer and the normals, and move the light to see brightness turn into characters.

## What you can do

- Pick an object: donut (torus), cube, ball, torus knot, a Christmas tree made of 33 parts, or a mug loaded from a `.obj` file.
- Drop in your own `.obj` model (or use the "your .obj" button).
- Drag to turn it (with a bit of momentum), scroll or pinch to move closer.
- Step through the pipeline: **points → wire → depth → normals → shade**.
- Move the light around, change the field of view and the camera distance.
- Switch the character ramp (classic, donut, blocks, dense, binary) or type your own.
- Toggle back-face culling, smooth vs flat normals, and hidden lines.
- Copy the current frame as plain text, or save it as a picture.

## How it works

Everything lives in `js/raster.js` (the engine, no DOM) and `js/geometry.js` (meshes).

1. **Model to world.** Each corner `p` is rotated by a 3×3 matrix: `p' = R · p`. Dragging multiplies a small rotation in front: `R ← Ry(dx) · Rx(dy) · R`. After many multiplications the matrix drifts, so it is re-orthonormalised with Gram–Schmidt every frame. The live `R` is printed on the page.
2. **World to camera.** The object is pushed `d` units in front of the eye: `z' = z + d`.
3. **Perspective projection.** With `f = 1 / tan(fov / 2)`:
   `x_screen = cx + f · x / z`, `y_screen = cy − f · y / z` (scaled to pixels). Characters are taller than they are wide, so the projection works in pixels and each cell is sampled at its centre.
4. **Back-face culling.** A triangle is skipped when its normal points away from the eye: `n · (p − eye) ≥ 0`.
5. **Rasterisation and z-buffer.** For every cell centre inside a triangle's box, barycentric weights come from edge functions. `1/z` is linear in screen space (z itself is not), so the depth test compares interpolated `1/z` and keeps the largest. Normals are interpolated perspective-correctly as `n/z`, then divided by `1/z`.
6. **Lighting.** `brightness = 0.08 + 0.78 · max(0, n · L) + 0.45 · (n · H)^28` (ambient, Lambert diffuse, Blinn–Phong highlight). Brightness picks a character from the ramp, and one of three tones of the object's colour.
7. **Normals.** Meshes are welded (seams and poles merged) and oriented with the signed volume `Σ a · (b × c) / 6`, so every face points outward. Each corner averages the faces around it whose angle is under 50°, which keeps the cube's edges sharp and the ball round.

The other views reuse the same buffers: **depth** maps `1/z` to the ramp, **normals** draws the surface direction with `- / | \` (and `o` where the surface faces you), **wire** draws mesh edges with a depth test so hidden lines disappear.

Drawing is done on a canvas through a glyph atlas: each character and colour pair is rendered once, then copied with `drawImage`, which keeps it fast on phones.

## Run it locally

It is a static site with ES modules, so any local server works:

```bash
npx serve .
# or
python3 -m http.server
```

Tests (Node 20+) cover the matrices, mesh welding and orientation, the OBJ reader, the z-buffer and each pipeline mode:

```bash
npm test
```

`npm run mug` regenerates `assets/mug.obj` from `tools/make-mug.mjs`.

## Files

```
index.html        page
css/style.css     hand-drawn look
js/math.js        3x3 matrices, rotation, light direction
js/geometry.js    parts, welding, normals, lathe, torus, knot, star
js/objects.js     the objects and their colours
js/obj.js         Wavefront .obj reader
js/raster.js      the engine: project, z-buffer, shade, modes
js/screen.js      glyph atlas canvas painter
js/app.js         controls and render loop
tests/            node:test suite
```

## License

MIT © naenalie
