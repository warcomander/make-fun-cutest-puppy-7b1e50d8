// Draw the Cutest Puppy — make.fun program/v1 entry.
// A program that draws ONE cute puppy portrait, in code only (shapes, pixels,
// procedural drawing — no copied photo or artwork), to /output/entry.png.
// Node 22, standard library only. Fully deterministic: seeded PRNG, no clock,
// no network, no environment input. Two runs produce byte-identical PNGs.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const W = 1024;
const H = 1024;

// ---- Seeded PRNG (mulberry32) — determinism for every speckle and bokeh dot.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0xc0ffee11);

// ---- Canvas: RGBA float buffer, painter's algorithm, soft edges.
const buf = new Float32Array(W * H * 4); // r,g,b,a in 0..255

type RGB = [number, number, number];

function clamp255(v: number) { return v < 0 ? 0 : v > 255 ? 255 : v; }

// Blend one pixel: source-over with coverage alpha 0..1.
function px(x: number, y: number, c: RGB, a: number) {
  const ix = Math.round(x), iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H || a <= 0) return;
  const o = (iy * W + ix) * 4;
  const sa = a < 1 ? a : 1;
  const da = buf[o + 3] / 255;
  const out = sa + da * (1 - sa);
  if (out <= 0) return;
  buf[o] = (c[0] * sa + buf[o] * da * (1 - sa)) / out;
  buf[o + 1] = (c[1] * sa + buf[o + 1] * da * (1 - sa)) / out;
  buf[o + 2] = (c[2] * sa + buf[o + 2] * da * (1 - sa)) / out;
  buf[o + 3] = out * 255;
}

function smoothstep(e0: number, e1: number, x: number) {
  const t = x < e0 ? 0 : x > e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
}

// Filled ellipse, optionally rotated (radians), with a soft feathered edge.
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a: number, rot = 0, soft = 2) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.max(0, Math.floor(cx - rx - soft - 2)), x1 = Math.min(W - 1, Math.ceil(cx + rx + soft + 2));
  const y0 = Math.max(0, Math.floor(cy - ry - soft - 2)), y1 = Math.min(H - 1, Math.ceil(cy + ry + soft + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const d = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
      if (d > 1.04) continue;
      const cov = 1 - smoothstep(1 - (soft / Math.max(rx, ry)) * 2, 1, Math.sqrt(Math.max(0, d)));
      px(x, y, c, a * cov);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, a: number, soft = 2) {
  ellipse(cx, cy, r, r, c, a, 0, soft);
}

// Thick line segment with round caps and soft edge.
function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a: number) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const pad = w / 2 + 3;
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - pad)), x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - pad)), y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + pad));
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      let t = len2 === 0 ? 0 : ((x + 0.5 - x1) * dx + (y + 0.5 - y1) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px2 = x1 + t * dx, py2 = y1 + t * dy;
      const d = Math.hypot(x + 0.5 - px2, y + 0.5 - py2);
      if (d > w / 2 + 2) continue;
      const cov = 1 - smoothstep(w / 2 - 1, w / 2 + 1.5, d);
      px(x, y, c, a * cov);
    }
  }
}

// Arc stroke: points on a circle band between angles a0..a1 (radians).
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, a: number) {
  const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) * r / 6));
  let px0 = cx + r * Math.cos(a0), py0 = cy + r * Math.sin(a0);
  for (let i = 1; i <= steps; i++) {
    const t = a0 + (a1 - a0) * (i / steps);
    const qx = cx + r * Math.cos(t), qy = cy + r * Math.sin(t);
    line(px0, py0, qx, qy, w, c, a);
    px0 = qx; py0 = qy;
  }
}

// Filled triangle with soft edge (for tuft spikes, bow wings, nose).
function triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c: RGB, a: number, soft = 2) {
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2, x3) - soft)), x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2, x3) + soft));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2, y3) - soft)), y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2, y3) + soft));
  const d = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
  if (Math.abs(d) < 1e-6) return;
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      const px2 = x + 0.5, py2 = y + 0.5;
      const l1 = ((x2 - px2) * (y3 - py2) - (y2 - py2) * (x3 - px2)) / d;
      const l2 = ((x3 - px2) * (y1 - py2) - (y3 - py2) * (x1 - px2)) / d;
      const l3 = 1 - l1 - l2;
      const m = Math.min(l1, l2, l3);
      if (m < -0.02) continue;
      const cov = 1 - smoothstep(-0.005, 0.03, -m);
      px(x, y, c, a * cov);
    }
  }
}

// Vertical gradient over the whole canvas.
function vgrad(cTop: RGB, cBot: RGB) {
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const c: RGB = [
      cTop[0] + (cBot[0] - cTop[0]) * t,
      cTop[1] + (cBot[1] - cTop[1]) * t,
      cTop[2] + (cBot[2] - cTop[2]) * t,
    ];
    for (let x = 0; x < W; x++) px(x, y, c, 1);
  }
}

// Soft radial glow: colour fading from a to 0 between r0 and r1.
function radialGlow(cx: number, cy: number, r0: number, r1: number, c: RGB, a: number) {
  const x0 = Math.max(0, Math.floor(cx - r1)), x1 = Math.min(W - 1, Math.ceil(cx + r1));
  const y0 = Math.max(0, Math.floor(cy - r1)), y1 = Math.min(H - 1, Math.ceil(cy + r1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > r1) continue;
      const cov = d <= r0 ? 1 : 1 - smoothstep(r0, r1, d);
      px(x, y, c, a * cov);
    }
  }
}

// Separable box blur over RGB (alpha untouched) — soft shadows and glow.
function blur(radius: number) {
  const r = Math.max(1, Math.round(radius));
  const tmp = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    let sr = 0, sg = 0, sb = 0;
    for (let x = -r; x <= r; x++) {
      const xx = x < 0 ? 0 : x >= W ? W - 1 : x;
      const o = (y * W + xx) * 4;
      sr += buf[o]; sg += buf[o + 1]; sb += buf[o + 2];
    }
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, n = 2 * r + 1;
      tmp[o] = sr / n; tmp[o + 1] = sg / n; tmp[o + 2] = sb / n; tmp[o + 3] = buf[o + 3];
      const xa = x - r < 0 ? 0 : x - r, xb = x + r + 1 >= W ? W - 1 : x + r + 1;
      const oa = (y * W + xa) * 4, ob = (y * W + xb) * 4;
      sr += buf[ob] - buf[oa]; sg += buf[ob + 1] - buf[oa + 1]; sb += buf[ob + 2] - buf[oa + 2];
    }
  }
  for (let x = 0; x < W; x++) {
    let sr = 0, sg = 0, sb = 0;
    for (let y = -r; y <= r; y++) {
      const yy = y < 0 ? 0 : y >= H ? H - 1 : y;
      const o = (yy * W + x) * 4;
      sr += tmp[o]; sg += tmp[o + 1]; sb += tmp[o + 2];
    }
    for (let y = 0; y < H; y++) {
      const o = (y * W + x) * 4, n = 2 * r + 1;
      buf[o] = sr / n; buf[o + 1] = sg / n; buf[o + 2] = sb / n;
      const ya = y - r < 0 ? 0 : y - r, yb = y + r + 1 >= H ? H - 1 : y + r + 1;
      const oa = (ya * W + x) * 4, ob = (yb * W + x) * 4;
      sr += tmp[ob] - tmp[oa]; sg += tmp[ob + 1] - tmp[oa + 1]; sb += tmp[ob + 2] - tmp[oa + 2];
    }
  }
}

// ---- PNG encoder (colour type 6, 8-bit, filter 0, zlib level 9).
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(b: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, ro = y * (1 + W * 4) + 1 + x * 4;
      raw[ro] = clamp255(Math.round(buf[o]));
      raw[ro + 1] = clamp255(Math.round(buf[o + 1]));
      raw[ro + 2] = clamp255(Math.round(buf[o + 2]));
      raw[ro + 3] = clamp255(Math.round(buf[o + 3]));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- Scene: the cutest puppy, painted in code. ----

const GOLD: RGB = [240, 190, 120];
const GOLD_DARK: RGB = [224, 164, 88];
const GOLD_LIGHT: RGB = [250, 212, 147];
const EAR_BROWN: RGB = [122, 74, 33];
const EAR_INNER: RGB = [201, 138, 75];
const CREAM: RGB = [255, 247, 234];
const DARK: RGB = [36, 18, 7];
const NOSE: RGB = [51, 32, 22];
const PINK: RGB = [244, 154, 165];
const BLUSH: RGB = [245, 168, 176];
const BOW: RGB = [232, 122, 138];
const BOW_DARK: RGB = [217, 95, 115];

function heart(cx: number, cy: number, s: number, c: RGB, a: number) {
  // Two overlapping lobes + a wide triangle so the lobes merge into one heart.
  circle(cx - s * 0.28, cy - s * 0.12, s * 0.38, c, a, 3);
  circle(cx + s * 0.28, cy - s * 0.12, s * 0.38, c, a, 3);
  triangle(cx - s * 0.64, cy - s * 0.12, cx + s * 0.64, cy - s * 0.12, cx, cy + s * 0.62, c, a, 3);
}

function sparkle(cx: number, cy: number, s: number, c: RGB, a: number) {
  line(cx - s, cy, cx + s, cy, 3, c, a);
  line(cx, cy - s, cx, cy + s, 3, c, a);
  line(cx - s * 0.6, cy - s * 0.6, cx + s * 0.6, cy + s * 0.6, 2, c, a * 0.7);
  line(cx - s * 0.6, cy + s * 0.6, cx + s * 0.6, cy - s * 0.6, 2, c, a * 0.7);
  circle(cx, cy, s * 0.22, c, a);
}

function eye(cx: number, cy: number) {
  // Warm rim, huge glossy dark disc, two catchlights: the "aww" engine.
  circle(cx, cy, 67, [107, 66, 32], 1, 4);
  circle(cx, cy, 61, DARK, 1, 3);
  circle(cx - 21, cy - 23, 18, [255, 255, 255], 0.96, 3);
  circle(cx + 19, cy + 17, 8, [255, 255, 255], 0.9, 2);
  circle(cx + 2, cy + 30, 4, [255, 255, 255], 0.35, 2);
  // Thin upper lash line framing the wide-open eye (no lid cap: big round
  // eyes read cuter than half-closed ones).
  arc(cx, cy, 63, Math.PI * 1.12, Math.PI * 1.88, 4, DARK, 0.8);
  // Two short lashes at the outer corner.
  const dir = cx < 512 ? -1 : 1;
  line(cx + dir * 58, cy - 14, cx + dir * 72, cy - 26, 4, DARK, 0.85);
  line(cx + dir * 61, cy + 2, cx + dir * 76, cy - 2, 4, DARK, 0.85);
}

function drawPuppy() {
  // 1. Warm cream-to-peach background + golden glow behind the head.
  vgrad([255, 246, 232], [255, 221, 176]);
  radialGlow(512, 470, 80, 520, [255, 214, 140], 0.55);
  radialGlow(512, 470, 40, 300, [255, 240, 200], 0.5);

  // 2. Soft pastel bokeh, floating high so the puppy stays the hero.
  const bokehCols: RGB[] = [[255, 200, 180], [255, 220, 150], [255, 255, 255], [255, 180, 200], [255, 205, 130]];
  for (let i = 0; i < 26; i++) {
    const bx = 40 + rand() * 944, by = 30 + rand() * 300, br = 12 + rand() * 34;
    circle(bx, by, br, bokehCols[i % bokehCols.length], 0.10 + rand() * 0.12, br * 0.9);
  }
  for (let i = 0; i < 8; i++) {
    const bx = 40 + rand() * 944, by = 700 + rand() * 280, br = 10 + rand() * 22;
    circle(bx, by, br, bokehCols[(i + 2) % bokehCols.length], 0.08 + rand() * 0.08, br * 0.9);
  }

  // 3. Ground shadow (feathered).
  ellipse(512, 968, 330, 40, [122, 74, 33], 0.30, 0, 26);

  // 4. Floppy ears behind the head, with warm inner ears.
  ellipse(252, 486, 112, 212, EAR_BROWN, 1, 0.5, 6);
  ellipse(772, 486, 112, 212, EAR_BROWN, 1, -0.5, 6);
  ellipse(268, 506, 58, 138, EAR_INNER, 1, 0.5, 6);
  ellipse(756, 506, 58, 138, EAR_INNER, 1, -0.5, 6);
  // Ear shading: a soft darker outer edge.
  ellipse(222, 506, 44, 150, [96, 56, 24], 0.32, 0.5, 12);
  ellipse(802, 506, 44, 150, [96, 56, 24], 0.32, -0.5, 12);

  // 5. Head: big golden round, forehead light, cheek warmth.
  ellipse(512, 478, 292, 262, GOLD, 1, 0, 5);
  radialGlow(512, 380, 40, 250, GOLD_LIGHT, 0.55);
  ellipse(300, 560, 90, 110, GOLD_DARK, 0.18, 0.3, 14);
  ellipse(724, 560, 90, 110, GOLD_DARK, 0.18, -0.3, 14);

  // 6. Forehead tuft: three soft spikes between the ears.
  triangle(462, 236, 492, 176, 516, 240, GOLD, 1, 4);
  triangle(498, 230, 528, 168, 552, 236, GOLD_DARK, 1, 4);
  triangle(536, 238, 562, 182, 586, 244, GOLD, 1, 4);

  // 7. Body and cream chest, so the head sits on something soft.
  ellipse(512, 812, 255, 178, GOLD_DARK, 1, 0, 5);
  ellipse(512, 884, 238, 118, CREAM, 1, 0, 5);

  // 8. Front paws with toe lines: a warm outline ring so they read against
  // the cream chest instead of melting into it.
  for (const pcx of [392, 632]) {
    ellipse(pcx, 902, 100, 72, [217, 168, 108], 0.55, 0, 5);
    ellipse(pcx, 902, 92, 64, [250, 234, 214], 1, 0, 5);
    line(pcx - 26, 872, pcx - 26, 922, 5, [217, 168, 108], 0.7);
    line(pcx + 26, 872, pcx + 26, 922, 5, [217, 168, 108], 0.7);
  }

  // 9. Cream muzzle patch.
  ellipse(512, 606, 186, 116, CREAM, 1, 0, 6);

  // 10. Tongue peeking out, slightly to the right — pure "aww".
  ellipse(542, 692, 34, 44, PINK, 1, 0.12, 5);
  line(542, 668, 542, 716, 4, [214, 110, 125], 0.8);

  // 11. Nose: soft rounded triangle with a glossy highlight.
  triangle(464, 566, 560, 566, 512, 622, NOSE, 1, 6);
  circle(464, 566, 12, NOSE, 1, 4);
  circle(560, 566, 12, NOSE, 1, 4);
  circle(512, 618, 10, NOSE, 1, 4);
  ellipse(492, 574, 11, 6, [255, 255, 255], 0.75, -0.4, 2);

  // 12. Philtrum + "w" mouth.
  line(512, 620, 512, 640, 5, NOSE, 0.95);
  arc(478, 618, 34, Math.PI * 0.12, Math.PI * 0.88, 5, NOSE, 0.95);
  arc(546, 618, 34, Math.PI * 0.12, Math.PI * 0.88, 5, NOSE, 0.95);

  // 13. Blush cheeks.
  ellipse(332, 588, 56, 30, BLUSH, 0.55, 0.1, 12);
  ellipse(692, 588, 56, 30, BLUSH, 0.55, -0.1, 12);

  // 14. Freckles on the muzzle.
  for (const [fx, fy] of [[440, 596], [452, 616], [436, 622], [584, 596], [572, 616], [588, 622]] as const) {
    circle(fx, fy, 3.5, [176, 122, 58], 0.55, 2);
  }

  // 15. The eyes — the whole picture hangs on them.
  eye(398, 468);
  eye(626, 468);

  // 16. Expressive brows: thin raised arcs above the eyes.
  arc(398, 404, 52, Math.PI * 1.15, Math.PI * 1.85, 6, [176, 122, 58], 0.7);
  arc(626, 404, 52, Math.PI * 1.15, Math.PI * 1.85, 6, [176, 122, 58], 0.7);

  // 17. Pink bow sitting ON the right ear (ear top edge passes ~y 300 here).
  triangle(706, 306, 654, 278, 654, 336, BOW, 1, 5);
  triangle(706, 306, 758, 278, 758, 336, BOW, 1, 5);
  circle(706, 306, 14, BOW_DARK, 1, 4);
  circle(702, 302, 5, [255, 255, 255], 0.6, 2);

  // 18. Floating hearts + sparkles around the puppy.
  heart(842, 296, 34, [244, 154, 165], 0.85);
  heart(168, 330, 26, [244, 154, 165], 0.75);
  heart(895, 730, 22, [255, 190, 200], 0.7);
  sparkle(150, 170, 16, [255, 255, 255], 0.9);
  sparkle(884, 150, 18, [255, 255, 255], 0.9);
  sparkle(906, 770, 13, [255, 220, 150], 0.85);
  sparkle(116, 760, 13, [255, 220, 150], 0.85);
  sparkle(512, 120, 12, [255, 255, 255], 0.8);

  // 19. Sparse paper speckles for a hand-drawn feel (cheap for the PNG).
  for (let i = 0; i < 500; i++) {
    const sx = rand() * W, sy = rand() * H;
    px(sx, sy, rand() > 0.5 ? [255, 255, 255] : [120, 70, 30], 0.05 + rand() * 0.05);
  }
}

// Gentle vignette: darken the corners so the puppy pops in the middle.
function vignette() {
  const cx = W / 2, cy = H / 2, max = Math.hypot(cx, cy);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / max;
      const f = 1 - 0.14 * smoothstep(0.62, 1.0, d);
      const o = (y * W + x) * 4;
      buf[o] *= f; buf[o + 1] *= f; buf[o + 2] *= f;
    }
  }
}

// ---- Main: draw, finish, write /output/entry.png. ----

function main() {
  drawPuppy();
  vignette();
  const png = encodePNG();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);
  const okSize = png.length <= 1048576;
  console.log(`entry.png: ${png.length} bytes, 1024x1024, size gate ${okSize ? 'PASS' : 'FAIL'}`);
  if (!okSize) {
    console.error('entry.png exceeds the 1 MiB gate');
    process.exit(1);
  }
}

main();
