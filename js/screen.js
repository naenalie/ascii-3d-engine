// Paints a character grid onto a canvas. Each (character, colour) pair is
// drawn once into a glyph atlas, then copied with drawImage, which is much
// faster than thousands of fillText calls per frame.
import { colorList } from './raster.js';

export class Screen {
  constructor(canvas, background) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.bg = background;
    this.fontSize = 11;
    this.slots = new Map();
  }

  // returns true if the grid size changed
  resize(fontSize) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(50, Math.round(rect.width)), h = Math.max(50, Math.round(rect.height));
    const changed = fontSize !== this.fontSize || dpr !== this.dpr || w !== this.w || h !== this.h;
    if (!changed && this.cols) return false;
    this.fontSize = fontSize;
    this.dpr = dpr;
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);

    const probe = document.createElement('canvas').getContext('2d');
    probe.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    this.cw = Math.max(3, probe.measureText('M').width);
    this.ch = Math.round(fontSize * 1.18);
    this.cols = Math.floor(w / this.cw);
    this.rows = Math.floor(h / this.ch);
    this.ox = (w - this.cols * this.cw) / 2;
    this.oy = (h - this.rows * this.ch) / 2;
    this.makeAtlas();
    return true;
  }

  makeAtlas() {
    this.atlas = document.createElement('canvas');
    this.pw = Math.ceil(this.cw * this.dpr) + 2;
    this.ph = Math.ceil(this.ch * this.dpr) + 2;
    this.perRow = 32;
    this.atlas.width = this.pw * this.perRow;
    this.atlas.height = this.ph * 8;
    this.actx = this.atlas.getContext('2d');
    this.slots.clear();
  }

  slot(code, colorIdx) {
    const key = code * 64 + colorIdx;
    let s = this.slots.get(key);
    if (s !== undefined) return s;
    s = this.slots.size;
    const need = Math.ceil((s + 1) / this.perRow) * this.ph;
    if (need > this.atlas.height) {
      const old = this.atlas;
      this.atlas = document.createElement('canvas');
      this.atlas.width = old.width;
      this.atlas.height = old.height * 2;
      this.actx = this.atlas.getContext('2d');
      this.actx.drawImage(old, 0, 0);
    }
    const x = (s % this.perRow) * this.pw, y = Math.floor(s / this.perRow) * this.ph;
    const a = this.actx;
    a.font = `700 ${this.fontSize * this.dpr}px "JetBrains Mono", monospace`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillStyle = colorList()[colorIdx];
    a.fillText(String.fromCharCode(code), x + this.pw / 2, y + this.ph / 2 + this.dpr * 0.5);
    this.slots.set(key, s);
    return s;
  }

  draw(frame) {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const { cols, glyph, color } = frame;
    const d = this.dpr;
    const pw = this.pw, ph = this.ph;
    for (let i = 0; i < glyph.length; i++) {
      const g = glyph[i];
      if (g === 32) continue;
      const s = this.slot(g, color[i]);
      const c = i % cols, r = (i - c) / cols;
      const dx = (this.ox + (c + 0.5) * this.cw) * d - pw / 2;
      const dy = (this.oy + (r + 0.5) * this.ch) * d - ph / 2;
      ctx.drawImage(this.atlas, (s % this.perRow) * pw, Math.floor(s / this.perRow) * ph, pw, ph, Math.round(dx), Math.round(dy), pw, ph);
    }
  }
}
