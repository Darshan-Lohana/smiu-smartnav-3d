/**
 * textures.js — procedural Canvas2D textures (no external image assets).
 * Every colour map is tagged sRGB; repeatable maps use RepeatWrapping and are
 * meant to be used with world-space UVs (see builderKit.worldBox).
 */
import * as THREE from 'three';

/** Small deterministic PRNG so the campus looks identical on every load. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(canvas, { repeat = true, srgb = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
}

const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;

function speckle(ctx, w, h, rand, count, light = 0.06, dark = 0.08, size = 2) {
  for (let i = 0; i < count; i++) {
    const v = rand();
    ctx.fillStyle = v < 0.5 ? `rgba(255,255,255,${light * rand()})` : `rgba(0,0,0,${dark * rand()})`;
    ctx.fillRect(rand() * w, rand() * h, size * (0.5 + rand()), size * (0.5 + rand()));
  }
}

/** Running-bond masonry (stone blocks or bricks). */
function masonry(ctx, w, h, rand, { bw, bh, base, vary, mortar, mortarW }) {
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, w, h);
  for (let row = 0; row < Math.round(h / bh); row++) {
    const y = row * bh, off = row % 2 ? bw / 2 : 0;
    const weathering = ctx.createLinearGradient(0, y, 0, y + bh);
    weathering.addColorStop(0, 'rgba(255,255,255,0.06)');
    weathering.addColorStop(1, 'rgba(0,0,0,0.08)');
    for (let col = 0; col < Math.round(w / bw); col++) {
      const x = col * bw + off;
      const [hh, ss, ll] = base;
      const tint = hsl(hh + (rand() - 0.5) * vary[0], ss + (rand() - 0.5) * vary[1], ll + (rand() - 0.5) * vary[2]);
      for (const start of x + bw > w ? [x, x - w] : [x]) {
        ctx.fillStyle = tint;
        ctx.fillRect(start + mortarW / 2, y + mortarW / 2, bw - mortarW, bh - mortarW);
        ctx.fillStyle = weathering;
        ctx.fillRect(start + mortarW / 2, y + mortarW / 2, bw - mortarW, bh - mortarW);
      }
    }
  }
}

// Three.js reads red for bump and green for roughness. One data texture can
// serve both maps while preserving their independent values.
function surfaceData(texture, { height = 0.64, roughness = 0.83, grain = 0.25, grid, seed }, aniso) {
  const size = 192;
  const [c, ctx] = makeCanvas(size, size);
  const image = texture.image;
  ctx.drawImage(image, 0, 0, size, size);
  const frame = ctx.getImageData(0, 0, size, size);
  const rand = mulberry32(seed);
  const { data } = frame;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const luminance = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / 255;
      const noise = (rand() - 0.5) * grain;
      let recess = 0;
      if (grid) {
        const [blockWidth, blockHeight, jointWidth, bond] = grid;
        const sy = (y + 0.5) * image.height / size;
        const row = Math.floor(sy / blockHeight);
        const sx = (x + 0.5) * image.width / size + (bond ? row % 2 * blockWidth / 2 : 0);
        const u = sx % blockWidth, v = sy % blockHeight;
        const edge = Math.min(u, blockWidth - u, v, blockHeight - v);
        recess = 1 - THREE.MathUtils.smoothstep(edge, jointWidth / 2, jointWidth * 1.4);
      }
      data[i] = 255 * (height + (luminance - 0.5) * grain + noise * 0.6 - recess * 0.36);
      data[i + 1] = 255 * (roughness + (0.5 - luminance) * grain * 0.6 + noise * 0.45 + recess * 0.12);
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(frame, 0, 0);
  return toTexture(c, { aniso, srgb: false });
}

function makeMarble(aniso) {
  const size = 384, period = Math.PI * 2 / size;
  const [c, ctx] = makeCanvas(size, size);
  const frame = ctx.createImageData(size, size);
  const rand = mulberry32(528);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * period, v = y * period;
      const layers = u + v * 2 + Math.sin(v + u * 2) * 0.66 + Math.sin(u * 3 - v) * 0.5;
      const fold = Math.abs(Math.sin(layers));
      const light = 218 + 10 * Math.sin(u - v * 2) + (rand() - 0.5) * 4;
      const vein = 52 * Math.exp(-fold * 24) + 18 * Math.exp(-fold * 6);
      const i = (y * size + x) * 4;
      frame.data[i] = light - vein;
      frame.data[i + 1] = light - vein * 0.94 - 1;
      frame.data[i + 2] = light - vein * 0.76 - 5;
      frame.data[i + 3] = 255;
    }
  }
  ctx.putImageData(frame, 0, 0);
  ctx.strokeStyle = '#aca9a1';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size);
  return toTexture(c, { aniso });
}

function makeTerrazzo(aniso) {
  const size = 384;
  const [c, ctx] = makeCanvas(size, size);
  const rand = mulberry32(529);
  const chips = ['#dad2c2', '#4b545a', '#8d6660', '#9a9084', '#5f7774', '#bbb3a5'];
  ctx.fillStyle = '#b1aba0';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size, y = rand() * size, r = 0.35 + rand() ** 2 * 5;
    ctx.fillStyle = chips[Math.floor(rand() * chips.length)];
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 0.2, y - r * 0.7);
    ctx.lineTo(x + r, y - r * 0.2);
    ctx.lineTo(x + r * 0.45, y + r * 0.68);
    ctx.closePath();
    ctx.fill();
  }
  speckle(ctx, size, size, rand, 1600, 0.14, 0.12, 1);
  return toTexture(c, { aniso });
}

function makeCanopy(aniso) {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = mulberry32(1633);
  const groups = [
    [0.47, 0.51, 0.39], [0.31, 0.43, 0.22], [0.68, 0.42, 0.22],
    [0.52, 0.28, 0.21], [0.37, 0.66, 0.23], [0.68, 0.66, 0.22],
  ];
  for (const [cx, cy, spread] of groups) {
    for (let i = 0; i < 300; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * spread * (0.88 + Math.sin(a * 5) * 0.12);
      const x = (cx + Math.cos(a) * r) * size, y = (cy + Math.sin(a) * r) * size;
      const length = 2.8 + rand() * 6;
      const light = 27 + rand() * 19 + (0.5 - y / size) * 7;
      ctx.fillStyle = hsl(83 + rand() * 23, 33 + rand() * 14, light);
      ctx.beginPath();
      ctx.ellipse(x, y, length, length * 0.32, a + rand() - 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return toTexture(canvas, { aniso, repeat: false });
}

function makePalmBark(aniso) {
  const [canvas, ctx] = makeCanvas(128, 256);
  const rand = mulberry32(1634);
  ctx.fillStyle = '#9b8c77';
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 16) {
    const g = ctx.createLinearGradient(0, y, 0, y + 16);
    g.addColorStop(0, '#716552');
    g.addColorStop(0.3, '#a99b86');
    g.addColorStop(1, '#988670');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 128, 16);
  }
  speckle(ctx, 128, 256, rand, 1700, 0.18, 0.18, 2);
  return toTexture(canvas, { aniso });
}

export function createTextures(maxAniso = 8) {
  const aniso = Math.min(8, maxAniso);
  const T = {};

  // Buff sandstone ashlar (Gizri-stone look) — world tile 2.4 m
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(11);
    masonry(ctx, 512, 512, r, { bw: 128, bh: 64, base: [40, 52, 72], vary: [6, 10, 8], mortar: '#b89d6e', mortarW: 3 });
    speckle(ctx, 512, 512, r, 9000, 0.08, 0.1, 2);
    T.sandstone = toTexture(c, { aniso });
  }
  // Red brick — world tile 2.0 m
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(22);
    masonry(ctx, 512, 512, r, { bw: 64, bh: 512 / 20, base: [12, 55, 38], vary: [6, 14, 10], mortar: '#d9c9ad', mortarW: 3 });
    speckle(ctx, 512, 512, r, 7000, 0.05, 0.12, 2);
    T.brick = toTexture(c, { aniso });
  }
  // Grey-beige colonial stone (Talpur House) — world tile 3 m
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(33);
    masonry(ctx, 512, 512, r, { bw: 512 / 3, bh: 512 / 6, base: [38, 18, 70], vary: [8, 8, 9], mortar: '#a59c8a', mortarW: 3 });
    speckle(ctx, 512, 512, r, 10000, 0.06, 0.1, 2);
    T.stone = toTexture(c, { aniso });
  }
  // Terracotta roof tiles — world tile 3 m
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(44);
    const rowH = 32, tileW = 24;
    for (let y = 0, row = 0; y < 512; y += rowH, row++) {
      const off = row % 2 ? tileW / 2 : 0;
      for (let x = -off; x < 512; x += tileW) {
        const l = 38 + (r() - 0.5) * 10;
        const g = ctx.createLinearGradient(x, 0, x + tileW, 0);
        g.addColorStop(0, hsl(14 + r() * 6, 58, l - 8));
        g.addColorStop(0.5, hsl(16 + r() * 6, 62, l + 6));
        g.addColorStop(1, hsl(14 + r() * 6, 58, l - 10));
        ctx.fillStyle = g;
        ctx.fillRect(x, y, tileW, rowH);
      }
      const sh = ctx.createLinearGradient(0, y, 0, y + rowH);
      sh.addColorStop(0, 'rgba(0,0,0,0.35)');
      sh.addColorStop(0.25, 'rgba(0,0,0,0)');
      sh.addColorStop(1, 'rgba(255,220,200,0.05)');
      ctx.fillStyle = sh;
      ctx.fillRect(0, y, 512, rowH);
    }
    speckle(ctx, 512, 512, r, 5000, 0.05, 0.12, 2);
    T.roofTiles = toTexture(c, { aniso });
  }
  // Grass — world tile 8 m
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(55);
    ctx.fillStyle = '#4d7a30';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26000; i++) {
      const x = r() * 512, y = r() * 512, l = 22 + r() * 22;
      ctx.strokeStyle = hsl(85 + r() * 25, 45 + r() * 15, l);
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 40; i++) {           // subtle mowing patches
      ctx.fillStyle = `rgba(${r() < 0.5 ? '255,255,200' : '0,30,0'},0.05)`;
      ctx.beginPath();
      ctx.arc(r() * 512, r() * 512, 20 + r() * 60, 0, Math.PI * 2);
      ctx.fill();
    }
    T.grass = toTexture(c, { aniso });
  }
  // Concrete pavers — world tile 4 m (0.5 m pavers)
  {
    const [c, ctx] = makeCanvas(512, 512);
    const r = mulberry32(66);
    ctx.fillStyle = '#8f887b';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = hsl(38 + r() * 8, 10 + r() * 6, 70 + (r() - 0.5) * 8);
        ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
      }
    }
    speckle(ctx, 512, 512, r, 8000, 0.08, 0.1, 2);
    T.paving = toTexture(c, { aniso });
  }
  // Red-brick herringbone-ish walkway — world tile 3 m
  {
    const [c, ctx] = makeCanvas(256, 256);
    const r = mulberry32(67);
    ctx.fillStyle = '#7a6a5c';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        const vertical = ((x + y) / 32) % 2 === 0;
        ctx.fillStyle = hsl(14 + r() * 10, 35 + r() * 10, 46 + (r() - 0.5) * 10);
        if (vertical) { ctx.fillRect(x + 2, y + 2, 13, 28); ctx.fillRect(x + 17, y + 2, 13, 28); }
        else { ctx.fillRect(x + 2, y + 2, 28, 13); ctx.fillRect(x + 2, y + 17, 28, 13); }
      }
    }
    speckle(ctx, 256, 256, r, 3000, 0.06, 0.1, 2);
    T.brickPaving = toTexture(c, { aniso });
  }
  // Asphalt — world tile 10 m
  {
    const [c, ctx] = makeCanvas(256, 256);
    const r = mulberry32(77);
    ctx.fillStyle = '#34373c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2100; i++) {
      const tone = Math.round(48 + r() * 27), x = r() * 256, y = r() * 256;
      ctx.fillStyle = `rgba(${tone},${tone},${tone + 2},0.65)`;
      ctx.fillRect(x, y, 1 + r() * 3, 0.8 + r() * 2);
    }
    speckle(ctx, 256, 256, r, 9000, 0.09, 0.15, 1.5);
    T.asphalt = toTexture(c, { aniso });
  }
  // Concrete — world tile 4 m
  {
    const [c, ctx] = makeCanvas(256, 256);
    const r = mulberry32(88);
    ctx.fillStyle = '#b4b0a7';
    ctx.fillRect(0, 0, 256, 256);
    speckle(ctx, 256, 256, r, 6000, 0.06, 0.07, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 254, 254);
    T.concrete = toTexture(c, { aniso });
  }
  // Dirt footpath (lawn shortcuts) — world tile 3 m
  {
    const [c, ctx] = makeCanvas(256, 256);
    const r = mulberry32(99);
    ctx.fillStyle = '#8a7456';
    ctx.fillRect(0, 0, 256, 256);
    speckle(ctx, 256, 256, r, 8000, 0.1, 0.15, 2.5);
    T.dirt = toTexture(c, { aniso });
  }

  T.marble = makeMarble(aniso);
  T.terrazzo = makeTerrazzo(aniso);
  T.canopy = makeCanopy(aniso);
  T.palmBark = makePalmBark(aniso);
  const relief = {
    sandstone: { grid: [128, 64, 3, true], grain: 0.21, roughness: 0.84, seed: 81 },
    brick: { grid: [64, 512 / 20, 3, true], grain: 0.33, roughness: 0.81, seed: 82 },
    stone: { grid: [512 / 3, 512 / 6, 3, true], grain: 0.27, roughness: 0.85, seed: 83 },
    paving: { grid: [64, 64, 3, false], grain: 0.24, roughness: 0.78, seed: 84 },
    brickPaving: { grain: 0.37, roughness: 0.84, seed: 85 },
    asphalt: { grain: 0.51, roughness: 0.91, seed: 86 },
    marble: { grid: [384, 384, 2, false], grain: 0.038, roughness: 0.73, seed: 87 },
    terrazzo: { grain: 0.14, roughness: 0.79, seed: 88 },
  };
  for (const [name, options] of Object.entries(relief)) {
    T[`${name}Bump`] = T[`${name}Roughness`] = surfaceData(T[name], options, aniso);
  }

  // IT Tower curtain wall: colour + alpha + night-emissive maps.
  // One texture tile = 8 panels (1.5 m) × 6 floors (4.2 m) = 12 m × 25.2 m.
  {
    const W = 1024, H = 1024, cols = 8, rows = 6, pw = W / cols, ph = H / rows;
    const [c, ctx] = makeCanvas(W, H);
    const [ca, cta] = makeCanvas(W, H);
    const [ce, cte] = makeCanvas(W, H);
    const r = mulberry32(123);
    cte.fillStyle = '#000';
    cte.fillRect(0, 0, W, H);
    cta.fillStyle = '#000';
    cta.fillRect(0, 0, W, H);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const g = ctx.createLinearGradient(0, y * ph, 0, (y + 1) * ph);
        g.addColorStop(0, '#a9cfe9');
        g.addColorStop(0.55, '#5d8fb5');
        g.addColorStop(1, '#2f5676');
        ctx.fillStyle = g;
        ctx.fillRect(x * pw, y * ph, pw, ph);
        cta.fillStyle = '#5a5a5a';                      // glass ≈ 0.35 opacity
        cta.fillRect(x * pw + 5, y * ph + 5, pw - 10, ph - 10);
        if (r() < 0.62) {                                // lit office at night
          const warm = r() < 0.55;
          cte.fillStyle = warm ? hsl(40, 90, 55 + r() * 20) : hsl(200, 70, 65 + r() * 15);
          cte.globalAlpha = 0.55 + r() * 0.45;
          cte.fillRect(x * pw + 6, y * ph + ph * 0.18, pw - 12, ph * 0.74);
          cte.globalAlpha = 1;
        }
      }
    }
    // mullions & transoms (opaque)
    ctx.fillStyle = '#2b3238';
    for (let x = 0; x <= cols; x++) ctx.fillRect(x * pw - 5, 0, 10, H);
    for (let y = 0; y <= rows; y++) { ctx.fillRect(0, y * ph - 6, W, 12); ctx.fillRect(0, y * ph + ph * 0.18 - 3, W, 6); }
    cta.fillStyle = '#fff';
    for (let x = 0; x <= cols; x++) cta.fillRect(x * pw - 5, 0, 10, H);
    for (let y = 0; y <= rows; y++) { cta.fillRect(0, y * ph - 6, W, 12); cta.fillRect(0, y * ph + ph * 0.18 - 3, W, 6); }
    T.itGlass = toTexture(c, { aniso });
    T.itGlassAlpha = toTexture(ca, { aniso, srgb: false });
    T.itGlassEmissive = toTexture(ce, { aniso });
  }

  // Background city facades (window grid + emissive) — tile = 4 windows × 4 floors (12.8 m)
  {
    const [c, ctx] = makeCanvas(256, 256);
    const [ce, cte] = makeCanvas(256, 256);
    const r = mulberry32(321);
    ctx.fillStyle = '#9a9a94';
    ctx.fillRect(0, 0, 256, 256);
    cte.fillStyle = '#000';
    cte.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        ctx.fillStyle = hsl(210, 15, 22 + r() * 12);
        ctx.fillRect(x * 64 + 10, y * 64 + 14, 44, 38);
        if (r() < 0.45) {
          cte.fillStyle = r() < 0.7 ? hsl(42, 85, 60 + r() * 15) : hsl(195, 60, 70);
          cte.fillRect(x * 64 + 10, y * 64 + 14, 44, 38);
        }
      }
    }
    speckle(ctx, 256, 256, r, 2500, 0.05, 0.08, 2);
    T.city = toTexture(c, { aniso });
    T.cityEmissive = toTexture(ce, { aniso });
  }

  // Soft radial glow (halos, lamp sprites, light pools)
  {
    const [c, ctx] = makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    T.glow = toTexture(c, { repeat: false });
  }
  // Ring (start / goal ground markers)
  {
    const [c, ctx] = makeCanvas(128, 128);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(64, 64, 40, 0, Math.PI * 2); ctx.stroke();
    T.ring = toTexture(c, { repeat: false });
  }
  // Water
  {
    const [c, ctx] = makeCanvas(256, 256);
    const r = mulberry32(5);
    ctx.fillStyle = '#2f6f9e';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 300; i++) {
      ctx.strokeStyle = `rgba(200,235,255,${0.08 + r() * 0.15})`;
      ctx.beginPath();
      const x = r() * 256, y = r() * 256;
      ctx.ellipse(x, y, 6 + r() * 14, 2 + r() * 3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    T.water = toTexture(c, { aniso });
  }
  return T;
}

/** Clock face (numerals drawn as ticks + Roman XII/III/VI/IX). */
export function makeClockFaceTexture() {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f3ead2';
  ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 10; ctx.strokeStyle = '#2a2219';
  ctx.beginPath(); ctx.arc(128, 128, 118, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#2a2219';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, big = i % 5 === 0;
    const r0 = big ? 92 : 102, r1 = 110;
    ctx.lineWidth = big ? 6 : 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0);
    ctx.lineTo(128 + Math.sin(a) * r1, 128 - Math.cos(a) * r1);
    ctx.strokeStyle = '#2a2219';
    ctx.stroke();
  }
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  [['XII', 0], ['III', 90], ['VI', 180], ['IX', 270]].forEach(([t, deg]) => {
    const a = (deg * Math.PI) / 180;
    ctx.fillText(t, 128 + Math.sin(a) * 72, 128 - Math.cos(a) * 72);
  });
  return toTexture(c, { repeat: false });
}

/** Text panel texture for signage. */
export function makeTextTexture(lines, {
  width = 512, height = 128, bg = '#1d3b2a', fg = '#f5f1e6', border = '#d9b45a',
  font = 'bold 44px "Segoe UI", Arial, sans-serif', subFont = '600 26px "Segoe UI", Arial, sans-serif', arrow = null,
} = {}) {
  const [c, ctx] = makeCanvas(width, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, width - 10, height - 10);
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const arr = Array.isArray(lines) ? lines : [lines];
  const pad = arrow ? 40 : 0;
  if (arr.length === 1) {
    ctx.font = font;
    ctx.fillText(arr[0], width / 2 + (arrow === 'left' ? pad / 2 : -pad / 2), height / 2 + 2, width - 40 - pad);
  } else {
    ctx.font = font;
    ctx.fillText(arr[0], width / 2, height * 0.38, width - 30);
    ctx.font = subFont;
    ctx.fillText(arr[1], width / 2, height * 0.74, width - 30);
  }
  if (arrow) {
    ctx.beginPath();
    const y = height / 2, x = arrow === 'left' ? 22 : width - 22, d = arrow === 'left' ? 1 : -1;
    ctx.moveTo(x, y); ctx.lineTo(x + d * 28, y - 22); ctx.lineTo(x + d * 28, y + 22); ctx.closePath();
    ctx.fill();
  }
  return toTexture(c, { repeat: false });
}
