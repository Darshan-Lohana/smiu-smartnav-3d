/**
 * campusBuilder.js — procedural architecture for the SMIU campus.
 *   • Main Building  : 1880s Victorian-Gothic quad — arcaded verandas, clock tower,
 *                      pointed-arch windows, corner pavilions, terracotta hip roofs.
 *   • Talpur House   : colonial stone block, two-storey colonnaded veranda, hip roof.
 *   • IT Tower       : 6-level glass curtain wall, concrete fins, visible stair core
 *                      and a working panoramic elevator.
 *   • Auxiliary Bldg : Sir Shahnawaz Bhutto Auditorium (vaulted) + SMIU Library.
 *   • Cafeteria      : timber-roofed glass pavilion with terrace umbrellas.
 * Grounds, foliage, lamps, walls, signage, city backdrop & crowds live in campusGrounds.js.
 */
import * as THREE from 'three';
import { BUILDINGS, stairTreadCount, floorName } from './campusData.js';
import { GeoBatch, worldBox, hipRoof, pyramid, archCurve, archPanel, archWindow, scaleUV } from './builderKit.js';
import { makeClockFaceTexture, makeTextTexture } from './textures.js';
import { buildGrounds } from './campusGrounds.js';

/* ------------------------------------------------------------------------- */
/* Materials                                                                  */
/* ------------------------------------------------------------------------- */
function makePalette(T) {
  const S = (o) => new THREE.MeshStandardMaterial(o);
  return {
    sandstone: S({ map: T.sandstone, bumpMap: T.sandstoneBump, bumpScale: 0.078, roughnessMap: T.sandstoneRoughness, color: 0xfff3e2, roughness: 0.95 }),
    sandstoneDark: S({ map: T.sandstone, color: 0xb59769, roughness: 0.92 }),
    brick: S({ map: T.brick, bumpMap: T.brickBump, bumpScale: 0.08, roughnessMap: T.brickRoughness, roughness: 0.95 }),
    trim: S({ color: 0xf1e6cc, roughness: 0.75 }),
    roof: S({ map: T.roofTiles, roughness: 0.8 }),
    stone: S({ map: T.stone, bumpMap: T.stoneBump, bumpScale: 0.073, roughnessMap: T.stoneRoughness, roughness: 0.94 }),
    stoneDark: S({ map: T.stone, color: 0x9d968a, roughness: 0.95 }),
    wood: S({ color: 0x5a3920, roughness: 0.7 }),
    shutter: S({ color: 0x2e6b57, roughness: 0.6 }),
    window: S({ color: 0x34434c, roughness: 0.27, metalness: 0.32, emissive: 0xffbe6a, emissiveIntensity: 0 }),
    concrete: S({ map: T.concrete, roughness: 0.85 }),
    darkConcrete: S({ map: T.concrete, color: 0x8a8781, roughness: 0.9 }),
    metal: S({ color: 0x8a939c, roughness: 0.35, metalness: 0.85 }),
    glass: S({
      map: T.itGlass, alphaMap: T.itGlassAlpha, emissiveMap: T.itGlassEmissive, emissive: 0xffffff,
      emissiveIntensity: 0.05, transparent: true, opacity: 0.22, roughness: 0.06, metalness: 0.35, envMapIntensity: 1.6,
      depthWrite: false, side: THREE.DoubleSide,
    }),
    glassPlain: S({ color: 0xa9cde3, transparent: true, opacity: 0.3, roughness: 0.05, metalness: 0.3, envMapIntensity: 1.5, depthWrite: false, side: THREE.DoubleSide }),
    plaster: S({ color: 0xece2cc, roughness: 0.92 }),
    copper: S({ color: 0x5e9488, roughness: 0.45, metalness: 0.55 }),
    screen: S({ color: 0x0a1624, emissive: 0x45b4ff, emissiveIntensity: 0.6, roughness: 0.3 }),
    desk: S({ color: 0xcdb898, roughness: 0.7 }),
    marble: S({ map: T.marble, bumpMap: T.marbleBump, bumpScale: 0.022, roughnessMap: T.marbleRoughness, color: 0xede3d2, roughness: 0.4 }),
    terrazzo: S({ map: T.terrazzo, bumpMap: T.terrazzoBump, bumpScale: 0.025, roughnessMap: T.terrazzoRoughness, color: 0xe3d8c6, roughness: 0.56 }),
    walnut: S({ color: 0x684735, roughness: 0.48 }),
    verdigris: S({ color: 0x244d46, metalness: 0.18, roughness: 0.5 }),
    merlot: S({ color: 0x922535, roughness: 0.81 }),
    acoustic: S({ color: 0x283748, roughness: 0.91 }),
    frost: S({ color: 0xaccbdd, transparent: true, opacity: 0.43, roughness: 0.31, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }),
    brass: S({ color: 0xb48038, metalness: 0.73, roughness: 0.39 }),
    upholstery: S({ color: 0x235858, roughness: 0.85 }),
    linen: S({ color: 0xf3d5a5, roughness: 0.77 }),
    blackSteel: S({ color: 0x26323a, metalness: 0.48, roughness: 0.38 }),
    opal: S({ color: 0xffefd6, emissive: 0xffe3c1, emissiveIntensity: 0.5, roughness: 0.49 }),
    amber: S({ color: 0xfca848, emissive: 0xffa13b, emissiveIntensity: 0.42, roughness: 0.4 }),
    teal: S({ color: 0x269ab6, emissive: 0x1ecaff, emissiveIntensity: 0.57, roughness: 0.38 }),
    water: S({ map: T.water, color: 0x80cae0, metalness: 0.38, roughness: 0.12 }),
    umbrellaA: S({ color: 0xc0392b, roughness: 0.8, side: THREE.DoubleSide }),
    umbrellaB: S({ color: 0xf3e9d2, roughness: 0.8, side: THREE.DoubleSide }),
  };
}
const pick = (pal, keys) => Object.fromEntries(keys.map((k) => [k, pal[k].clone()]));

/** Emissive text sign (glows at night). */
function makeSign(lines, w, h, opts = {}) {
  const tex = makeTextTexture(lines, opts);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12, roughness: 0.6 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.userData.sign = true;
  return mesh;
}

/** Arched windows along a facade. axis: facade normal axis; n: +1/-1. */
function facadeWindows(b, { axis, c, n, a0, a1, spacing, ys, w = 1.3, h = 2.6, k = 0.72, skip = () => false, key = 'window', sill = 'trim' }) {
  const geo = archWindow(w, h, k);
  const ry = axis === 'x' ? (n > 0 ? Math.PI / 2 : -Math.PI / 2) : (n > 0 ? 0 : Math.PI);
  const count = Math.max(1, Math.floor((a1 - a0) / spacing));
  const start = (a0 + a1) / 2 - ((count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    const a = start + i * spacing;
    if (skip(a)) continue;
    // Don't draw a window, sill or shutter through an open doorway.
    const gaps = axis === 'x' ? ({ '-26': [-37, -44], '26': [-38] })[c]
      : ({ '-25': [-18, 18], '-32': [-30, 30], '-50': [-31, 31, -22] })[c];
    if (gaps?.some(center => Math.abs(center - a) < 1.92)) continue;
    for (const y of ys) {
      if (axis === 'x') {
        b.add(key, geo, { x: c + n * 0.145, y, z: a, ry });
        if (sill) b.add(sill, worldBox(0.3, 0.12, w + 0.35), { x: c + n * 0.12, y: y - 0.06, z: a });
      } else {
        b.add(key, geo, { x: a, y, z: c + n * 0.145, ry });
        if (sill) b.add(sill, worldBox(w + 0.35, 0.12, 0.3), { x: a, y: y - 0.06, z: c + n * 0.12 });
      }
    }
  }
}

/** Clock face with animated hands. */
function makeClock(clockMat, rimMat, handMat) {
  const pivot = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.6, 40), clockMat);
  face.position.z = 0.02;
  const rim = new THREE.Mesh(new THREE.RingGeometry(1.58, 1.9, 40), rimMat);
  rim.position.z = 0.03;
  const hg = new THREE.BoxGeometry(0.14, 0.9, 0.04); hg.translate(0, 0.38, 0);
  const mg = new THREE.BoxGeometry(0.08, 1.35, 0.04); mg.translate(0, 0.6, 0);
  const hour = new THREE.Mesh(hg, handMat); hour.position.z = 0.07;
  const minute = new THREE.Mesh(mg, handMat); minute.position.z = 0.1;
  pivot.add(face, rim, hour, minute);
  return { pivot, hour, minute };
}

/* ------------------------------------------------------------------------- */
/* Main Building (1880s Victorian-Gothic heritage quad)                       */
/* ------------------------------------------------------------------------- */
function wall(batch, material, axis, fixed, start, end, base, top, doors = [], thickness = 0.24) {
  const span = (a, b, low, high) => {
    if (b <= a || high <= low) return;
    const c = fixed - thickness / 2, d = fixed + thickness / 2;
    // Use the same edges for the physical wall and the opening above each door.
    if (!batch.walls) batch.walls = [];
    const bounds = axis === 'x' ? [c, d, a, b] : [a, b, c, d];
    batch.walls.push([...bounds, low, high]);
    if (axis === 'x') batch.span(material, c, d, low, high, a, b);
    else batch.span(material, a, b, low, high, c, d);
  };
  let cursor = start;
  for (const center of doors) {
    span(cursor, center - 1.1, base, top);
    span(center - 1.1, center + 1.1, base + 2.8, top);
    cursor = center + 1.1;
  }
  span(cursor, end, base, top);
}

function roomShell(batch, material, bounds, base, top, doors = {}) {
  const [x0, x1, z0, z1] = bounds;
  wall(batch, material, 'x', x0, z0 + 0.12, z1 - 0.12, base, top, doors.west);
  wall(batch, material, 'x', x1, z0 + 0.12, z1 - 0.12, base, top, doors.east);
  wall(batch, material, 'z', z0, x0 - 0.12, x1 + 0.12, base, top, doors.north);
  wall(batch, material, 'z', z1, x0 - 0.12, x1 + 0.12, base, top, doors.south);
}

// Carved stone around the pointed arches, batched with the existing trim.
function archTrim(width, spring, border) {
  const shape = new THREE.Shape();
  const inner = archCurve(width, spring, 0.72);
  const outer = archCurve(width + border * 2, spring, 0.72);
  shape.setFromPoints([...inner, ...outer.reverse()]);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false });
}

function buildMainBuilding(pal, out) {
  const B = BUILDINGS.MB, base = B.baseY, fh = B.floorH, top = base + 2 * fh;
  const m = pick(pal, ['sandstone', 'sandstoneDark', 'brick', 'trim', 'roof', 'wood', 'window', 'metal']);
  const b = new GeoBatch();
  const T24 = { tex: 2.4 };

  // Plinth, porch floor and steps
  b.span('sandstoneDark', -38.4, 38.4, 0, base, -60.6, -21.4, T24);
  b.span('sandstoneDark', -4.4, 4.4, 0, base, -21.4, -17.4, T24);
  b.span('sandstoneDark', -4, 4, 0, 0.4, -17.4, -16.5);
  b.span('sandstoneDark', -4, 4, 0, 0.2, -16.5, -15.6);

  // Ranges around the courtyard. Ground floor of the front range is split by
  // the vaulted passage under the clock tower.
  roomShell(b, 'sandstone', [-36, -4.6, -32, -25], base, top, { south: [-18], north: [-30] });
  roomShell(b, 'sandstone', [4.6, 36, -32, -25], base, top, { south: [18], north: [30] });
  wall(b, 'sandstone', 'x', -36, -59.88, -50.12, base, top);
  wall(b, 'sandstone', 'x', 36, -59.88, -50.12, base, top);
  wall(b, 'sandstone', 'z', -60, -36.12, 36.12, base, top);
  wall(b, 'sandstone', 'z', -50, -36.12, 36.12, base, base + fh, [-31, 31]);
  wall(b, 'sandstone', 'z', -50, -36.12, 36.12, base + fh, top, [-22]);
  wall(b, 'sandstone', 'x', -36, -50, -32, base, top, [-36]);
  wall(b, 'sandstone', 'x', -26, -50, -32, base, base + fh, [-37]);
  wall(b, 'sandstone', 'x', -26, -50, -32, base + fh, top, [-44]);
  wall(b, 'sandstone', 'x', 36, -50, -32, base, top, [-40]);
  wall(b, 'sandstone', 'x', 26, -50, -32, base, top, [-38]);
  b.span('trim', -35.8, 35.8, base + fh - 0.22, base + fh, -59.8, -50);
  b.span('trim', -35.8, -26.2, base + fh - 0.22, base + fh, -50, -44);
  b.span('trim', -35.8, -32.15, base + fh - 0.22, base + fh, -44, -32);
  b.span('trim', -29.85, -26.2, base + fh - 0.22, base + fh, -44, -32);
  b.span('trim', 26.2, 35.8, base + fh - 0.22, base + fh, -50, -32);
  b.span('trim', -26.2, -18, base + fh - 0.22, base + fh, -50, -43.7);
  b.span('trim', -31.3, -26.1, base + fh - 0.22, base + fh, -45, -43);
  // Veranda (between arcade and front range): mid-floor slab
  b.span('trim', -28, 28, base + fh - 0.35, base + fh, -25, -22.6);

  // Recessed veranda walls are shaded under the arcade even in Lite.
  for (const side of [-1, 1]) {
    for (const [start, end] of [[4.65, 16.9], [19.1, 28]]) {
      b.box('sandstoneDark', end - start, fh * 2 - 0.24, 0.022, side * (start + end) / 2, base, -24.87);
    }
    b.box('sandstoneDark', 2.2, fh * 2 - 3.04, 0.022, 18 * side, base + 2.8, -24.87);
  }

  // Front arcade — 12 bays per storey, buff stone below, red brick above
  const arch = archPanel(4, fh, 0.6, 2.7, 3.2, 0.72, 2.4);
  const frame = archTrim(2.7, 3.2, 0.19);
  for (let x = -26; x <= 26; x += 4) {
    if (Math.abs(x) < 4) continue;
    b.add('sandstone', arch, { x, y: base, z: -22.3 });
    b.add('brick', arch, { x, y: base + fh, z: -22.3 });
    for (const y of [base, base + fh]) {
      b.add('trim', frame, { x, y, z: -21.99 });
      for (const side of [-1, 1]) {
        const cx = x + 1.46 * side;
        b.box('trim', 0.2, 3.2, 0.16, cx, y, -21.95);
        b.box('trim', 0.46, 0.17, 0.36, cx, y + 3.03, -21.95);
        b.box('sandstoneDark', 0.42, 0.32, 0.28, cx, y, -21.95);
      }
    }
    b.box('wood', 2.85, 0.08, 0.09, x, base + fh + 0.94, -22.18);
    for (let post = -4; post <= 4; post++) {
      b.box('wood', 0.05, 0.94, 0.06, x + post * 0.30, base + fh, -22.18);
    }
  }
  b.span('trim', -28, 28, base + fh - 0.3, base + fh + 0.15, -22.75, -21.85);
  b.span('trim', -28.2, 28.2, top - 0.45, top, -22.85, -21.75);

  // Corner pavilions with pyramid roofs
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -38 : 28, x1 = sx < 0 ? -28 : 38, cx = (x0 + x1) / 2;
    b.span('sandstone', x0, x1, base, top + 2.6, -31.5, -21.5, T24);
    b.span('brick', x0 - 0.12, x1 + 0.12, base, base + 1.3, -31.62, -21.38);
    b.span('trim', x0 - 0.2, x1 + 0.2, base + fh - 0.25, base + fh + 0.15, -31.7, -21.3);
    b.span('brick', x0 - 0.15, x1 + 0.15, top + 1.6, top + 2.2, -31.65, -21.35);
    b.span('trim', x0 - 0.3, x1 + 0.3, top + 2.2, top + 2.6, -31.8, -21.2);
    b.add('roof', pyramid(10.8, 5.6), { x: cx, y: top + 2.6, z: -26.5 });
    b.add('metal', new THREE.ConeGeometry(0.18, 1.6, 8), { x: cx, y: top + 8.9, z: -26.5 });
    facadeWindows(b, { axis: 'z', c: -21.5, n: 1, a0: x0 + 1, a1: x1 - 1, spacing: 4, ys: [base + 1.1, base + fh + 1.1], h: 2.4 });
    facadeWindows(b, { axis: 'x', c: sx < 0 ? x0 : x1, n: sx, a0: -31, a1: -22, spacing: 4, ys: [base + 1.1, base + fh + 1.1] });
  }

  // Clock tower over the entrance passage
  for (const [px, pz] of [[-3.7, -30.7], [3.7, -30.7], [-3.7, -23.3], [3.7, -23.3]]) {
    b.box('sandstone', 1.6, fh, 1.6, px, base, pz, T24);
  }
  b.span('sandstone', -4.5, 4.5, base + fh, 24.6, -31.5, -22.5, T24);
  for (const y of [12.2, 16.4]) b.span('brick', -4.75, 4.75, y, y + 0.55, -31.75, -22.25);
  b.span('trim', -4.9, 4.9, 24.6, 25.3, -31.9, -22.1);
  for (const [px, pz] of [[-4.3, -31.3], [4.3, -31.3], [-4.3, -22.7], [4.3, -22.7]]) {
    b.box('sandstone', 1.0, 2.2, 1.0, px, 25.3, pz);
    b.add('roof', pyramid(1.1, 1.6), { x: px, y: 27.5, z: pz });
  }
  b.add('roof', pyramid(7.6, 8.6), { x: 0, y: 25.3, z: -27 });
  b.add('metal', new THREE.ConeGeometry(0.22, 2.2, 8), { x: 0, y: 35.0, z: -27 });
  b.add('metal', new THREE.SphereGeometry(0.35, 10, 8), { x: 0, y: 34.1, z: -27 });
  // belfry openings (glow at night)
  for (const [ax, c, n] of [['z', -22.5, 1], ['z', -31.5, -1], ['x', -4.5, -1], ['x', 4.5, 1]]) {
    facadeWindows(b, { axis: ax, c, n, a0: ax === 'z' ? -3.2 : -30.2, a1: ax === 'z' ? 3.2 : -23.8, spacing: 3.2, ys: [21.0], w: 1.2, h: 3.0, k: 0.8 });
  }

  // Entrance porch (porte-cochère) with Gothic arches
  b.add('sandstone', archPanel(8.8, 7.0, 0.6, 4.8, 4.2, 0.72, 2.4), { x: 0, y: base, z: -17.7 });
  for (const sx of [-1, 1]) b.add('sandstone', archPanel(4.4, 7.0, 0.5, 2.6, 3.8, 0.72, 2.4), { x: sx * 4.15, y: base, z: -19.7, ry: Math.PI / 2 });
  b.span('trim', -4.7, 4.7, base + 7.0, base + 7.45, -22.4, -17.1);
  b.span('sandstone', -4.7, 4.7, base + 7.45, base + 8.4, -17.6, -17.1);
  for (const sx of [-1, 1]) {
    b.box('sandstone', 0.8, 1.6, 0.8, sx * 4.3, base + 7.45, -17.35);
    b.add('roof', pyramid(0.9, 1.3), { x: sx * 4.3, y: base + 9.05, z: -17.35 });
  }

  // Clock tower piers, twin recesses and the entrance arch.
  b.add('trim', archTrim(4.8, 4.2, 0.35), { y: base, z: -17.39 });
  for (const side of [-1, 1]) {
    b.box('trim', 0.34, 4.2, 0.32, side*2.57, base, -17.32);
    b.box('trim', 0.67, 0.24, 0.46, side*2.57, base+3.96, -17.32);
    b.box('brick', 0.62, 18.55, 0.48, side*4.05, base+fh, -22.42);
    b.box('trim', 0.16, 18.55, 0.14, side*3.65, base+fh, -22.17);
    b.add('window', archWindow(1.64, 3.65, 0.72), { x: side*1.42, y: 12.96, z: -22.43 });
    b.add('trim', archTrim(1.64, 2.59, 0.14), { x: side*1.42, y: 12.96, z: -22.4 });
  }
  // Windows — outer faces, courtyard faces and behind the veranda
  const ys = [base + 1.1, base + fh + 1.1];
  facadeWindows(b, { axis: 'x', c: -36, n: -1, a0: -60, a1: -32, spacing: 4, ys, skip: (z) => Math.abs(z + 36) < 1.5 });
  facadeWindows(b, { axis: 'x', c: 36, n: 1, a0: -60, a1: -32, spacing: 4, ys, skip: (z) => Math.abs(z + 40) < 1.5 });
  facadeWindows(b, { axis: 'z', c: -60, n: -1, a0: -36, a1: 36, spacing: 4, ys });
  facadeWindows(b, { axis: 'x', c: -26, n: 1, a0: -50, a1: -32, spacing: 3.6, ys });
  facadeWindows(b, { axis: 'x', c: 26, n: -1, a0: -50, a1: -32, spacing: 3.6, ys });
  facadeWindows(b, { axis: 'z', c: -32, n: -1, a0: -26, a1: 26, spacing: 4, ys, skip: (x) => Math.abs(x) < 3 });
  facadeWindows(b, { axis: 'z', c: -50, n: 1, a0: -26, a1: 26, spacing: 4, ys });
  facadeWindows(b, { axis: 'z', c: -25, n: 1, a0: -28, a1: 28, spacing: 4, ys, w: 1.5, h: 3.2, skip: (x) => Math.abs(x) < 4 });
  // side doors (west stair hall / east hall)
  b.box('trim', 0.25, 0.4, 2.8, -36.15, base + 3.3, -36);
  b.box('trim', 0.25, 0.4, 2.8, 36.15, base + 3.3, -40);
  b.span('sandstoneDark', -37.8, -36, 0, 0.3, -37.5, -34.5);
  b.span('sandstoneDark', 36, 37.8, 0, 0.3, -41.5, -38.5);

  // Hipped terracotta roofs
  b.add('roof', hipRoof(56.8, 10.8, 3.6), { x: 0, y: top, z: -27 });
  b.add('roof', hipRoof(73.2, 10.8, 3.6), { x: 0, y: top, z: -55 });
  b.add('roof', hipRoof(11.2, 18.4, 3.6), { x: -31, y: top, z: -41 });
  b.add('roof', hipRoof(11.2, 18.4, 3.6), { x: 31, y: top, z: -41 });

  const group = b.build(m, { name: 'MainBuilding' });

  // Clock faces (4 sides) with live hands
  const clockTex = makeClockFaceTexture();
  const clockMat = new THREE.MeshStandardMaterial({ map: clockTex, emissive: 0xffe2a8, emissiveMap: clockTex, emissiveIntensity: 0, roughness: 0.6 });
  const handMat = new THREE.MeshStandardMaterial({ color: 0x1d1a16, roughness: 0.5 });
  for (const [x, z, ry] of [[0, -22.42, 0], [0, -31.58, Math.PI], [-4.58, -27, -Math.PI / 2], [4.58, -27, Math.PI / 2]]) {
    const c = makeClock(clockMat, m.trim, handMat);
    c.pivot.position.set(x, 18.9, z);
    c.pivot.rotation.y = ry;
    group.add(c.pivot);
    out.clocks.push(c);
  }
  out.clockMaterial = clockMat;

  const plaque = makeSign(['SINDH MADRESSATUL ISLAM', 'ESTD. 1885'], 7.4, 0.86, { width: 1024, height: 120, bg: '#e9dcc0', fg: '#4a2f1b', border: '#8c5a33', font: 'bold 54px Georgia, serif', subFont: 'bold 34px Georgia, serif' });
  plaque.position.set(0, base + 7.93, -17.07);
  group.add(plaque);
  out.signs.push(plaque);

  return { group, mats: m };
}

/* ------------------------------------------------------------------------- */
/* Talpur House (colonial stone, two-storey veranda)                          */
/* ------------------------------------------------------------------------- */
function buildTalpurHouse(pal, out) {
  const B = BUILDINGS.TH, base = B.baseY, fh = B.floorH, top = base + 2 * fh;
  const m = pick(pal, ['stone', 'stoneDark', 'trim', 'roof', 'wood', 'shutter', 'window']);
  const b = new GeoBatch();
  b.span('stoneDark', 45.4, 78.6, 0, base, -36.6, -17.4, { tex: 3 });
  roomShell(b, 'stone', [46, 78, -36, -21], base, top, { south: [62], west: [-29] });
  for (const [left, right, front, back] of [[46.2, 70.85, -35.8, -21.2], [73.15, 77.8, -35.8, -21.2],
    [70.85, 73.15, -35.8, -31], [70.85, 73.15, -23, -21.2]]) {
    b.span('trim', left, right, base + fh - 0.22, base + fh, front, back);
  }
  b.span('trim', 46, 78, base + fh - 0.3, base + fh, -21, -17.7);              // upper veranda floor
  // colonnade (two storeys)
  const col = new THREE.CylinderGeometry(0.24, 0.29, fh - 0.8, 14);
  for (let x = 47; x <= 77.01; x += 3) {
    if (x === 62) continue; // keep the central entrance clear
    for (const yb of [base, base + fh]) {
      b.add('trim', col, { x, y: yb + 0.25 + (fh - 0.8) / 2, z: -18.1 });
      b.span('trim', x - 0.4, x + 0.4, yb, yb + 0.25, -18.5, -17.7);
      b.span('trim', x - 0.42, x + 0.42, yb + fh - 0.55, yb + fh - 0.3, -18.52, -17.68);
    }
  }
  const verandaArch = archPanel(3, 1.95, 0.4, 2.54, 0.34, 0.5);
  for (let x = 48.5; x < 77; x += 3) {
    for (const y of [base, base + fh]) b.add('stone', verandaArch, { x, y: y + fh - 1.95, z: -18.1 });
  }
  // upper-veranda balustrade
  b.span('trim', 46, 78, base + fh + 0.95, base + fh + 1.07, -18.0, -17.78);
  for (let x = 46.3; x < 78; x += 0.36) {
    if (Math.abs(((x - 47) % 3 + 3) % 3) < 0.35) continue;
    b.box('trim', 0.07, 0.95, 0.07, x, base + fh, -17.9);
  }
  // windows with green timber shutters
  const shutterWin = (axis, c, n, a, y) => {
    if (axis === 'z') {
      b.box('window', 1.2, 2.3, 0.06, a, y, c + n * 0.14);
      b.box('trim', 1.5, 0.14, 0.3, a, y - 0.12, c + n * 0.12);
      for (const s of [-1, 1]) b.box('shutter', 0.58, 2.3, 0.06, a + s * 0.92, y, c + n * 0.16);
    } else {
      b.box('window', 0.06, 2.3, 1.2, c + n * 0.14, y, a);
      b.box('trim', 0.3, 0.14, 1.5, c + n * 0.12, y - 0.12, a);
      for (const s of [-1, 1]) b.box('shutter', 0.06, 2.3, 0.58, c + n * 0.16, y, a + s * 0.92);
    }
  };
  for (let x = 48.5; x <= 76; x += 3) {
    for (const y of [base + 1.2, base + fh + 1.2]) if (Math.abs(x - 62) > 1.6 || y > base + 2) shutterWin('z', -21, 1, x, y);
  }
  for (let x = 48; x <= 76.5; x += 3.5) for (const y of [base + 1.2, base + fh + 1.2]) shutterWin('z', -36, -1, x, y);
  for (let z = -34; z <= -22; z += 3.6) {
    for (const y of [base + 1.2, base + fh + 1.2]) {
      if (!(Math.abs(z + 29) < 1.5 && y < base + 2)) shutterWin('x', 46, -1, z, y);
      shutterWin('x', 78, 1, z, y);
    }
  }
  // entrance & side door (Env Lab)
  b.box('trim', 2.6, 0.35, 0.18, 62, base + 3.4, -20.9);
  b.span('stoneDark', 44.4, 45.4, 0, 0.3, -30.2, -27.8);
  b.span('stoneDark', 59.5, 64.5, 0, 0.25, -17.4, -16.4);
  // hipped roof over body + veranda
  b.add('roof', hipRoof(33.8, 20.6, 4.4), { x: 62, y: top, z: -26.9 });
  const group = b.build(m, { name: 'TalpurHouse' });
  const sign = makeSign('TALPUR HOUSE', 4.6, 0.72, { width: 512, height: 80, bg: '#24452f', border: '#d8b25a', font: 'bold 50px Georgia, serif' });
  sign.position.set(62, base + fh - 1.05, -17.95);
  group.add(sign);
  out.signs.push(sign);
  return { group, mats: m };
}

/* ------------------------------------------------------------------------- */
/* IT Tower (modern glass & concrete, 6 levels)                               */
/* ------------------------------------------------------------------------- */
function createDetailedStaircase(graph, edge, materials, signs) {
  const floor = graph.node(edge.a);
  const points = graph.edgePolyline(edge);
  const width = floor.building === 'IT' ? 1.44 : 2.0;
  // Combine steps, trim and rails by material instead of drawing each piece.
  const batch = new GeoBatch();
  const step = new THREE.BoxGeometry(1, 1, 1);
  const box = (key, w, h, d, x, y, z, yaw) =>
    batch.add(key, step, { x, y, z, ry: yaw, sx: w, sy: h, sz: d });
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dz = b.z - a.z, rise = b.y - a.y;
    const run = Math.hypot(dx, dz);
    if (run < 0.001) continue;
    const yaw = Math.atan2(dx, dz);
    const count = stairTreadCount(a, b, BUILDINGS[floor.building].floorH);
    if (!count) {
      if (i !== 1 && i !== points.length - 1) {
        box('concrete', width, 0.18, run + 0.02, (a.x + b.x) / 2, a.y - 0.09, (a.z + b.z) / 2, yaw);
      }
      continue;
    }
    const depth = run / count;
    const height = rise / count;
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count, top = a.y + (k + 1) * height;
      const x = a.x + dx * t, z = a.z + dz * t;
      const thickness = height + 0.15;
      box('concrete', width, thickness, depth, x, top - thickness / 2, z, yaw);
      box('nosing', width - 0.08, 0.025, 0.032,
        a.x + dx * (k + 0.04) / count, top + 0.012, a.z + dz * (k + 0.04) / count, yaw);
    }
    for (const side of [-1, 1]) {
      const sx = side * width * 0.47 * dz / run, sz = -side * width * 0.47 * dx / run;
      // Keep turning room at both ends. Solid bounds use the same inset.
      const railStart = 0.15, railEnd = 0.85;
      const postCount = Math.ceil(run / 0.36);
      for (let j=0; j<=postCount; j++) {
        const t = railStart + (railEnd - railStart) * j / postCount;
        box('metal', 0.035, 0.95, 0.035, a.x+dx*t+sx, a.y+rise*t+0.475, a.z+dz*t+sz, yaw);
      }
      for (const [heightOffset, thickness] of [[0.95, 0.065], [0.22, 0.035]]) {
        const rail = new THREE.BoxGeometry(thickness, thickness, Math.hypot(run, rise) * (railEnd - railStart));
        rail.rotateX(-Math.atan2(rise, run));
        batch.add(heightOffset > 0.5 ? 'timber' : 'metal', rail, {
          x: (a.x+b.x)/2+sx, y: (a.y+b.y)/2+heightOffset, z: (a.z+b.z)/2+sz, ry:yaw,
        });
      }
    }
  }
  const group = batch.build(materials, { name: `Staircase ${edge.a} → ${edge.b}` });
  const steps = group.children.find(mesh => mesh.material === materials.concrete);
  if (steps) {
    const outline = new THREE.LineBasicMaterial({ color: 0x182937, transparent: true, opacity: 0.16 });
    steps.add(new THREE.LineSegments(new THREE.EdgesGeometry(steps.geometry), outline));
  }
  const landing = graph.node(edge.b);
  const sign = makeSign(floorName(landing.floor), 1.1, 0.3, { width: 384, height: 110, bg: '#122a40', fg: '#fff', border: '#38bdf8' });
  sign.position.set(landing.x + width / 2, landing.y + 1.5, landing.z - 0.5);
  group.add(sign);
  signs.push(sign);
  return group;
}

function buildITTower(pal, out) {
  const B = BUILDINGS.IT, base = B.baseY, fh = B.floorH, n = B.floors, top = base + n * fh;
  const { x0, x1, z0, z1 } = B.footprint;
  const m = pick(pal, ['concrete', 'darkConcrete', 'glass', 'glassPlain', 'metal']);
  const b = new GeoBatch(), roof = new GeoBatch();
  b.span('darkConcrete', x0 - 1, x1 + 1, 0, base, z0 - 1, z1, { tex: 4 });

  // floor slabs with openings for the stair well and elevator shaft
  const SX0 = -73.7, SX1 = -70.3, SZ0 = -60.7, SZ1 = -56.6;   // stair hole
  const EX0 = -62.4, EX1 = -59.6, EZ0 = -57.4, EZ1 = -54.6;   // shaft hole
  const X0 = x0 - 0.3, X1 = x1 + 0.3, Z0 = z0 - 0.3, Z1 = z1 + 0.3;
  for (let k = 1; k <= n; k++) {
    const y = base + k * fh, ya = y - 0.35;
    const s = (a, bb, c, d) => b.span('concrete', a, bb, ya, y, c, d, { tex: 4 });
    if (k === n) { roof.span('concrete', X0, X1, ya, y, Z0, Z1); continue; }
    s(X0, X1, EZ1, Z1);
    s(X0, EX0, SZ1, EZ1); s(EX1, X1, SZ1, EZ1);
    s(X0, SX0, EZ0, SZ1); s(SX1, EX0, EZ0, SZ1); s(EX1, X1, EZ0, SZ1);
    s(X0, SX0, SZ0, EZ0); s(SX1, X1, SZ0, EZ0);
    s(X0, X1, Z0, SZ0);
  }
  // glass curtain walls (one texture tile = 12 m × 6 floors)
  const H = top - base, W = x1 - x0, D = z1 - z0;
  const glassPlane = (w) => scaleUV(new THREE.PlaneGeometry(w, H), w / 12, 1);
  const frontGlass = (left, right, low, high) => {
    b.add('glass', scaleUV(new THREE.PlaneGeometry(right - left, high - low), (right - left) / 12, (high - low) / H),
      { x: (left + right) / 2, y: (low + high) / 2, z: z1 - 0.15 });
  };
  frontGlass(x0, -67.1, base, top);
  frontGlass(-64.9, x1, base, top);
  frontGlass(-67.1, -64.9, base + 2.8, top);
  b.add('glass', glassPlane(W), { x: (x0 + x1) / 2, y: base + H / 2, z: z0 + 0.15, ry: Math.PI });
  b.add('glass', glassPlane(D), { x: x1 - 0.15, y: base + H / 2, z: (z0 + z1) / 2, ry: Math.PI / 2 });
  b.add('glass', glassPlane(D), { x: x0 + 0.15, y: base + H / 2, z: (z0 + z1) / 2, ry: -Math.PI / 2 });
  // vertical concrete fins
  for (let x = x0 + 1; x <= x1 - 0.99; x += 2) {
    b.span('concrete', x - 0.11, x + 0.11, Math.abs(x + 66) < 1.23 ? base + 2.8 : base, top + 0.6, z1 - 0.05, z1 + 0.95);
    b.span('concrete', x - 0.11, x + 0.11, base, top + 0.6, z0 - 0.95, z0 + 0.05);
  }
  for (let z = z0 + 1; z <= z1 - 0.99; z += 2) {
    b.span('concrete', x1 - 0.05, x1 + 0.95, base, top + 0.6, z - 0.11, z + 0.11);
    b.span('concrete', x0 - 0.95, x0 + 0.05, base, top + 0.6, z - 0.11, z + 0.11);
  }
  // roof parapet + plant
  roof.span('concrete', X0, X1, top, top + 1.1, Z1 - 0.3, Z1);
  roof.span('concrete', X0, X1, top, top + 1.1, Z0, Z0 + 0.3);
  roof.span('concrete', X0, X0 + 0.3, top, top + 1.1, Z0, Z1);
  roof.span('concrete', X1 - 0.3, X1, top, top + 1.1, Z0, Z1);
  roof.span('darkConcrete', -74, -67, top, top + 2.6, -60.5, -55);
  roof.span('metal', -64, -59.5, top, top + 1.8, -58.5, -55.5);
  roof.span('metal', -70, -66, top, top + 1.2, -50, -46);
  // sign frame
  roof.span('metal', -71.2, -60.8, top + 1.0, top + 1.25, z1 + 0.1, z1 + 0.4);
  // entrance canopy, steps and ramp
  b.span('concrete', -70.5, -61.5, base + 3.6, base + 4.0, -42, -38.2);
  for (const x of [-70, -62]) b.add('metal', new THREE.CylinderGeometry(0.1, 0.1, base + 3.6, 10), { x, y: (base + 3.6) / 2, z: -38.6 });
  b.span('darkConcrete', -69.5, -60.9, 0, base, -42, -39.1);
  b.span('darkConcrete', -60.9, -58.65, 0, base, -42, -40.2);
  const ramp = worldBox(2.2, 0.18, Math.hypot(5, base));
  b.add('darkConcrete', ramp, { x: -59.8, y: base / 2 - 0.09, z: -37.7, rx: Math.atan2(base, 5) });

  // panoramic elevator shaft: posts, glass and floor rings
  for (const [px, pz] of [[-62.3, -57.3], [-59.7, -57.3], [-62.3, -54.7], [-59.7, -54.7]]) {
    b.span('metal', px - 0.08, px + 0.08, base, top + 1.6, pz - 0.08, pz + 0.08);
  }
  b.span('glassPlain', -62.3, -62.2, base, top + 1.6, -57.3, -54.7);
  b.span('glassPlain', -59.8, -59.7, base, top + 1.6, -57.3, -54.7);
  b.span('glassPlain', -62.3, -59.7, base, top + 1.6, -57.3, -57.2);
  b.span('metal', -62.5, -59.5, top + 1.6, top + 2.0, -57.5, -54.5);

  const group = b.build(m, { name: 'ITTower', noShadow: ['glass', 'glassPlain'] });
  const roofGroup = roof.build(pick(m, ['concrete', 'darkConcrete', 'metal']), { name: 'IT:Roof' });
  roofGroup.userData.cutawayRole = 'roof';
  group.add(roofGroup);

  // elevator car (animated by the character controller)
  const carMat = new THREE.MeshStandardMaterial({ color: 0xb9c3cc, metalness: 0.7, roughness: 0.3, emissive: 0x9fd8ff, emissiveIntensity: 0.15 });
  const car = new THREE.Group();
  const cg = new GeoBatch();
  cg.span('car', -1.15, 1.15, -0.12, 0, -1.15, 1.15);
  cg.span('car', -1.15, 1.15, 2.6, 2.75, -1.15, 1.15);
  cg.span('glass', -1.15, -1.05, 0.12, 2.6, -1.15, 1.15);
  cg.span('glass', 1.05, 1.15, 0.12, 2.6, -1.15, 1.15);
  cg.span('glass', -1.15, 1.15, 0.12, 2.6, -1.15, -1.05);
  car.add(cg.build({ car: carMat, glass: m.glassPlain.clone() }, { name: 'ElevatorCabinGroup', noShadow: ['glass'] }));
  car.userData.cutawayRole = 'interior';
  car.position.set(-61, base, -56);
  group.add(car);
  out.elevator = { car, x: -61, z: -56, material: carMat };

  const sign = makeSign('SMIU  IT TOWER', 10.2, 1.5, { width: 1024, height: 150, bg: '#0d1b2a', fg: '#e8f6ff', border: '#38bdf8', font: 'bold 92px "Segoe UI", Arial, sans-serif' });
  sign.position.set(-66, top + 2.0, z1 + 0.42);
  group.add(sign);
  out.signs.push(sign);
  out.itGlass = m.glass;
  return { group, mats: m };
}

/* ------------------------------------------------------------------------- */
/* Auxiliary Building — Auditorium (barrel vault) + Library                   */
/* ------------------------------------------------------------------------- */
function buildAuxiliary(pal, out) {
  const base = BUILDINGS.AUX.baseY;
  const m = pick(pal, ['brick', 'trim', 'plaster', 'copper', 'glassPlain', 'window', 'metal', 'sandstoneDark', 'wood']);
  const b = new GeoBatch();
  b.span('sandstoneDark', -84.5, -45.5, 0, base, 25.5, 62.5, { tex: 2.4 });
  // Library block (2 storeys, red brick, vertical strip windows)
  roomShell(b, 'brick', [-62, -46, 26, 40], base, 11.3, { north: [-51.1], south: [-52.1] });
  b.span('roof', -62.3, -45.7, 11.3, 12.1, 25.7, 40.3);
  b.span('trim', -62.0, -46.0, base + 5.3, base + 5.55, 26.0, 40.0);
  for (let x = -60; x <= -47.9; x += 2.4) if (Math.abs(x + 51.1) > 1.8) b.box('window', 1.0, 8.6, 0.12, x, base + 1.4, 25.95);
  for (let z = 28.5; z <= 38.1; z += 2.4) b.box('window', 0.12, 8.6, 1.0, -45.95, base + 1.4, z);
  b.span('trim', -56, -52, base + 3.3, base + 3.6, 24.4, 26);                  // door canopy
  b.span('sandstoneDark', -56, -52, 0, 0.25, 24.4, 25.5);
  // Foyer (glass box + canopy towards the plaza)
  roomShell(b, 'glassPlain', [-58, -46.2, 40.23, 48], base, base + 5.2, { north: [-52.1], east: [44], west: [46.2] });
  b.span('roof', -58.5, -42, base + 5.2, base + 5.7, 39.5, 48.5);
  for (const z of [40.2, 47.8]) b.add('metal', new THREE.CylinderGeometry(0.12, 0.12, 5.2, 10), { x: -42.6, y: base + 2.6, z });
  // Auditorium hall
  roomShell(b, 'plaster', [-84, -58.25, 36, 62], base, 12.3, { east: [46.2] });
  wall(b, 'brick', 'z', 62.2, -84.2, -57.8, base, base + 1.4);
  b.span('roof', -84.3, -57.7, 12.3, 12.8, 35.7, 62.3);
  for (let z = 49; z <= 61.1; z += 3) b.span('brick', -58.0, -57.6, base, 12.3, z - 0.4, z + 0.4);
  for (let x = -82; x <= -59.9; x += 3.2) {
    b.span('brick', x - 0.4, x + 0.4, base, 12.3, 62.0, 62.4);
    b.span('brick', x - 0.4, x + 0.4, base, 12.3, 35.6, 36.0);
  }
  for (let z = 38; z <= 60.1; z += 3.2) b.span('brick', -84.4, -84.0, base, 12.3, z - 0.4, z + 0.4);
  for (let x = -80.4; x <= -61; x += 3.2) b.box('window', 1.1, 5.0, 0.1, x, base + 3.5, 62.45);
  // barrel-vault roof
  const half = 13.7, sag = 4.2, shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  for (let i = 0; i <= 24; i++) {
    const x = -half + (2 * half * i) / 24;
    shape.lineTo(x, sag * (1 - (x / half) ** 2));
  }
  shape.lineTo(-half, 0);
  const vault = scaleUV(new THREE.ExtrudeGeometry(shape, { depth: 26.8, bevelEnabled: false }), 1 / 3);
  b.add('copper', vault, { x: -71, y: 12.8, z: 35.6 });
  m.roof = m.trim.clone();
  const group = b.build(m, { name: 'AuxiliaryBuilding', noShadow: ['glassPlain'] });

  const aud = makeSign(['SIR SHAHNAWAZ BHUTTO', 'AUDITORIUM'], 9.2, 2.1, { width: 1024, height: 234, bg: '#3a1f1a', fg: '#fbefd9', border: '#d4a64a', font: 'bold 74px Georgia, serif', subFont: 'bold 62px Georgia, serif' });
  aud.position.set(-57.5, 8.6, 55.2);
  aud.rotation.y = Math.PI / 2;
  const lib = makeSign('SMIU LIBRARY', 6.2, 1.0, { width: 640, height: 104, bg: '#13263f', border: '#d4a64a', font: 'bold 62px Georgia, serif' });
  lib.position.set(-45.86, 9.6, 33.2);
  lib.rotation.y = Math.PI / 2;
  const lib2 = lib.clone();
  lib2.position.set(-54, 9.6, 25.86);
  lib2.rotation.y = Math.PI;
  group.add(aud, lib, lib2);
  out.signs.push(aud, lib, lib2);
  return { group, mats: m };
}

/* ------------------------------------------------------------------------- */
/* Cafeteria pavilion                                                         */
/* ------------------------------------------------------------------------- */
function buildCafeteria(pal, out) {
  const base = BUILDINGS.CAF.baseY;
  const m = pick(pal, ['darkConcrete', 'glassPlain', 'wood', 'trim', 'metal', 'desk', 'umbrellaA', 'umbrellaB']);
  const b = new GeoBatch();
  b.span('darkConcrete', -64.5, -47.5, 0, base, -8.5, 8.5, { tex: 4 });
  roomShell(b, 'glassPlain', [-63.8, -48.2, -7.8, 7.8], base, base + 4.2, { north: [-49.7], east: [4.5] });
  b.span('roofWood', -66, -46, base + 4.2, base + 4.65, -10, 10);
  b.span('roof', -66.1, -45.9, base + 4.65, base + 4.95, -10.1, 10.1);
  for (const x of [-63.9, -56, -48.1]) for (const z of [-7.9, 0, 7.9]) {
    if (x === -56 && z === 0) continue;
    b.span('metal', x - 0.1, x + 0.1, base, base + 4.2, z - 0.1, z + 0.1);
  }
  const top = new THREE.CylinderGeometry(0.55, 0.55, 0.06, 16), leg = new THREE.CylinderGeometry(0.06, 0.06, 0.74, 8);
  // terrace umbrellas (west side)
  const canopy = new THREE.ConeGeometry(1.7, 0.7, 8, 1, true);
  for (const [i, z] of [-6, -2, 2, 6].entries()) {
    b.add('desk', top, { x: -71, y: 0.77, z });
    b.add('metal', leg, { x: -71, y: 0.37, z });
    b.add('metal', new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), { x: -71, y: 1.2, z });
    b.add(i % 2 ? 'umbrellaA' : 'umbrellaB', canopy, { x: -71, y: 2.55, z });
  }
  m.roofWood = m.wood.clone();
  m.roof = m.trim.clone();
  const group = b.build(m, { name: 'Cafeteria', noShadow: ['glassPlain'] });
  const sign = makeSign('CAFETERIA', 4.8, 0.5, { width: 512, height: 64, bg: '#5a2d14', fg: '#fff3dc', border: null, font: 'bold 44px "Segoe UI", Arial, sans-serif' });
  sign.position.set(-45.88, base + 4.8, 0);
  sign.rotation.y = Math.PI / 2;
  group.add(sign);
  out.signs.push(sign);
  return { group, mats: m };
}

/** Decorative solid volumes and their floor-specific collision bounds. */
function furnishInteriors(id, graph, group, palette, out) {
  const batch = new GeoBatch();
  const mats = pick(palette, ['sandstone', 'trim', 'metal', 'glassPlain', 'screen', 'wood', 'marble',
    'terrazzo', 'walnut', 'verdigris', 'merlot', 'acoustic', 'frost', 'brass', 'upholstery', 'linen', 'blackSteel', 'opal', 'amber', 'teal', 'water']);
  const plan = Object.fromEntries(graph.nodeList.filter((node) => node.building === id).map((node) => [node.id, node]));
  const walk = graph.edges.filter((edge) => graph.node(edge.a).building === id || graph.node(edge.b).building === id)
    .flatMap((edge) => {
      const line = graph.edgePolyline(edge);
      return line.slice(1).map((p, i) => [line[i], p]);
    });
  const box = (...parts) => batch.box(...parts);
  const blockers = [];
  const fits = (x, y, z, w, d) => {
    const r = 0.45;
    return !walk.some(([a, b]) => {
      if (y + 0.45 < Math.min(a.y, b.y) || y - 0.45 > Math.max(a.y, b.y)) return false;
      // Segment vs the footprint expanded by the avatar radius. Test both x/z slabs.
      let low = 0, high = 1;
      for (const [start, end, center, half] of [[a.x, b.x, x, w / 2 + r], [a.z, b.z, z, d / 2 + r]]) {
        const delta = end - start, min = center - half, max = center + half;
        if (Math.abs(delta) < 1e-5) {
          if (start < min || start > max) return false;
          continue;
        }
        const near = (min - start) / delta, far = (max - start) / delta;
        low = Math.max(low, Math.min(near, far));
        high = Math.min(high, Math.max(near, far));
        if (low > high) return false;
      }
      return true;
    });
  };
  const place = (x, y, z, w, d, model, height = 1.35) => {
    if (!fits(x, y, z, w, d)) return false;
    if (blockers.some((o) => Math.abs(y - o.y0) < 0.35 &&
      x + w / 2 > o.x0 && x - w / 2 < o.x1 && z + d / 2 > o.z0 && z - d / 2 < o.z1)) return false;
    model(x, y, z, w, d);
    blockers.push({ type: 'box', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, y1: y + height });
    return true;
  };
  const flooring = (material, x, y, z, w, d) => {
    batch.add(material, scaleUV(new THREE.PlaneGeometry(w, d), w / 3, d / 3), { x, y: y + 0.012, z, rx: -Math.PI / 2 });
  };
  const fixtures = [];
  const light = (x, y, z, color = 0xffd3a1, strength = 42) => {
    box('blackSteel', 1.15, 0.075, 0.24, x, y + 0.025, z);
    box('opal', 0.97, 0.035, 0.16, x, y, z);
    fixtures.push({ x, y: y - 0.16, z, color, strength });
  };
  const floorBorder = (material, x, y, z, w, d) => {
    const band = 0.065, level = y + 0.017;
    for (const side of [-1, 1]) {
      box(material, w, 0.012, band, x, level, z + side * (d - band) / 2);
      box(material, band, 0.012, d - 2 * band, x + side * (w - band) / 2, level, z);
    }
  };
  const pendant = (x, y, z, radius, color, strength) => {
    const rotation = { rx: Math.PI / 2 };
    batch.add('blackSteel', new THREE.TorusGeometry(radius, 0.065, 8, 40), { x, y, z, ...rotation });
    batch.add('opal', new THREE.TorusGeometry(radius - 0.034, 0.027, 8, 40), { x, y: y - 0.055, z, ...rotation });
    for (const angle of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {
      box('blackSteel', 0.025, 0.30, 0.025, x + radius * Math.cos(angle), y, z + radius * Math.sin(angle));
    }
    fixtures.push({ x, y: y - 0.22, z, color, strength });
  };
  const ribbedPanel = (x, y, z, w, h, front, body, rib = 'walnut') => {
    const direction = front > 0 ? 1 : -1;
    box(body, w, h, 0.18, x, y, z);
    const count = Math.floor(w / 0.28);
    for (let i = 0; i < count; i++) {
      box(rib, 0.072, h - 0.14, 0.06, x + (i - (count - 1) / 2) * 0.28, y + 0.07, z + direction * 0.107);
    }
    box('brass', w - 0.03, 0.026, 0.031, x, y + 0.06, z + direction * 0.147);
  };
  const planter = (x, y, z, w, d) => {
    batch.add('verdigris', new THREE.CylinderGeometry(w * 0.43, w * 0.31, 0.45, 14), { x, y: y + 0.225, z });
    batch.add('brass', new THREE.TorusGeometry(w * 0.427, 0.019, 6, 18), { x, y: y + 0.444, z, rx: Math.PI / 2 });
    batch.add('walnut', new THREE.CylinderGeometry(w * 0.38, w * 0.38, 0.02, 14), { x, y: y + 0.443, z });
    batch.add('walnut', new THREE.CylinderGeometry(0.022, 0.038, 0.91, 8), { x, y: y + 0.86, z });
    for (const [dx, dy, dz, angle] of [[-.13, .84, .06, .47], [.13, .99, -.12, -.40], [.02, 1.17, .13, .31], [-.09, 1.28, -.05, -.35]]) {
      batch.add('verdigris', new THREE.SphereGeometry(1, 10, 6), {
        x: x + dx * w, y: y + dy, z: z + dz * d, sx: w * 0.28, sy: 0.17, sz: d * 0.18, rz: angle,
      });
    }
  };
  const desk = (x, y, z, w, d, surface = 'wood') => {
    box(surface, w, 0.085, d, x, y + 0.73, z);
    for (const dx of [-w / 2 + 0.085, w / 2 - 0.085]) {
      for (const dz of [-d / 2 + 0.085, d / 2 - 0.085]) box('blackSteel', 0.045, 0.73, 0.045, x + dx, y, z + dz);
    }
    box(surface, w - 0.13, 0.22, 0.05, x, y + 0.45, z - d / 2 + 0.075);
  };
  const lounge = (x, y, z, w, d) => {
    box('blackSteel', w - 0.16, 0.15, d - 0.12, x, y, z);
    box('upholstery', w, 0.26, d, x, y + 0.15, z);
    box('upholstery', w, 0.39, 0.18, x, y + 0.41, z + d / 2 - 0.09);
    for (const dx of [-1, 1]) box('wood', 0.11, 0.23, d, x + dx * (w / 2 - 0.055), y + 0.38, z);
    for (const k of [-1, 1]) box('linen', w * 0.43, 0.095, d * 0.62, x + k * w * 0.224, y + 0.407, z - 0.065);
  };
  const chair = (x, y, z, w, d) => {
    for (const dx of [-0.18, 0.18]) {
      for (const dz of [-0.15, 0.15]) box('blackSteel', 0.035, 0.43, 0.035, x + dx, y, z + dz);
    }
    const auditorium = id === 'AUX' && x < -62;
    const seat = auditorium ? 'merlot' : 'upholstery';
    const back = z + (auditorium ? -1 : 1) * (d / 2 - 0.04);
    box(seat, w, 0.075, d, x, y + 0.43, z);
    box('blackSteel', 0.04, 0.31, 0.04, x, y + 0.43, back);
    box(seat, w, 0.34, 0.085, x, y + 0.58, back);
  };
  const monitor = (x, y, z, w = 0.49) => {
    box('blackSteel', w + 0.046, 0.33, 0.05, x, y + 0.075, z);
    box('screen', w, 0.28, 0.013, x, y + 0.10, z + 0.029);
    box('teal', w * 0.76, 0.016, 0.015, x, y + 0.345, z + 0.035);
    box('blackSteel', 0.046, 0.10, 0.042, x, y + 0.028, z);
    box('metal', 0.18, 0.033, 0.14, x, y, z + 0.03);
  };
  const exhibit = (x, y, z, w, d) => {
    box('wood', w, 0.74, d, x, y, z);
    box('brass', w + 0.045, 0.06, d + 0.035, x, y + 0.74, z);
    for (const dx of [-w / 2 + 0.018, w / 2 - 0.018]) box('glassPlain', 0.028, 0.41, d, x + dx, y + 0.8, z);
    for (const dz of [-d / 2 + 0.018, d / 2 - 0.018]) box('glassPlain', w - 0.055, 0.41, 0.028, x, y + 0.8, z + dz);
    box('frost', w, 0.027, d, x, y + 1.21, z);
    box('linen', w * 0.76, 0.07, d * 0.72, x, y + 0.8, z);
    batch.add('wood', new THREE.CylinderGeometry(0.11, 0.17, 0.19, 10), { x: x - 0.18, y: y + 0.97, z });
    box('amber', 0.32, 0.024, 0.25, x + 0.21, y + 0.872, z);
  };
  const frame = (x, y, z, w, h, detail, front = 1) => {
    box('wood', w, h, 0.055, x, y, z);
    box('brass', w - 0.07, h - 0.07, 0.022, x, y + 0.035, z + front * 0.039);
    box('linen', w - 0.12, h - 0.12, 0.022, x, y + 0.06, z + front * 0.054);
    detail(x, y, z, w, h);
  };
  const archStudy = (x, y, z, w, h) => {
    const image = archPanel(w * 0.68, h * 0.61, 0.014, w * 0.38, h * 0.46, 0.8);
    batch.add('sandstone', image, { x, y: y + h * 0.18, z: z + 0.073 });
  };
  const presentation = (x, y, z, w, h, dark = false, front = 1) => {
    frame(x, y, z, w, h, () => {
      box(dark ? 'screen' : 'opal', w - 0.18, h - 0.18, 0.021, x, y + 0.09, z + front * 0.074);
      if (dark) {
        for (let k = 0; k < 5; k++) box(k > 1 ? 'teal' : 'linen', w * (0.25 + k * 0.08), 0.023, 0.01,
          x - w * (0.21 - k * 0.032), y + 0.2 + k * 0.09, z + front * 0.091);
      }
    }, front);
  };

  if (id === 'MB') {
    const a = plan.ADMIN, m = plan.JINNAH_MUSEUM, c = plan.CR_A02, q = plan.MB_COURTYARD;
    flooring('marble', -20.3, a.y, -28.5, 30.9, 6.7);
    flooring('marble', 0, a.y, -26.7, 7.3, 8.5);
    floorBorder('walnut', 0, a.y, -26.7, 6.4, 8.2);
    for (const z of [-23.4, -27.1, -30.8]) {
      box('walnut', 7.8, 0.23, 0.21, 0, a.y + 4.95, z);
      box('blackSteel', 0.05, 0.98, 0.05, 0, a.y + 4, z);
      batch.add('opal', new THREE.CylinderGeometry(0.2, 0.14, 0.42, 6), { y: a.y + 3.8, z });
      box('brass', 0.34, 0.05, 0.34, 0, a.y + 3.57, z);
    }
    flooring('marble', 20.3, m.y, -28.5, 30.9, 6.7);
    floorBorder('brass', -20.3, a.y, -28.5, 30.45, 6.21);
    floorBorder('verdigris', 20.3, m.y, -28.5, 30.45, 6.21);
    // Walnut and lattice gallery panels sit inside the room shell, away from the rear exits.
    for (const [x, width] of [[11.7, 8.5], [23.3, 9.9]]) {
      ribbedPanel(x, m.y, -31.73, width, 2.66, 1, 'verdigris');
    }
    flooring('terrazzo', -22.1, c.y, -54.9, 12.0, 9.55);
    flooring('terrazzo', q.x, q.y, -41, 50.7, 17.55);
    place(-13.8, a.y, -29.6, 3.1, 0.86, (x, y, z, w, d) => {
      box('wood', w, 0.91, d, x, y, z);
      box('marble', w + 0.05, 0.075, d + 0.05, x, y + 0.91, z);
      box('brass', w - 0.13, 0.027, 0.025, x, y + 0.75, z + d / 2 + 0.015);
      monitor(x + 0.68, y + 0.99, z - 0.09);
    });
    place(-11.4, a.y, -26.1, 2.5, 0.85, lounge);
    place(-23, a.y, -29.1, 2.4, 0.85, lounge);
    place(-11.5, a.y, -28, 1.15, 0.61, (x,y,z,w,d) => {
      box('wood', w, 0.35, d, x, y, z);
      box('marble', w + 0.045, 0.055, d + 0.045, x, y + 0.35, z);
    });
    for (const x of [-15.2, -12.6, -10]) frame(x, a.y + 1.32, -31.84, 1.25, 0.85, archStudy);
    for (const x of [10.4, 12.65, 15, 21.8, 24.2, 26.45]) place(x, m.y, -27.15, 1.46, 0.79, exhibit);
    for (const x of [11.4, 14.25, 17.1, 20, 22.85, 25.7]) frame(x, m.y + 1.32, -31.50, 1.5, 1.0, archStudy);
    for (const x of [-25.7, -24, -20, -18.3]) {
      for (const z of [-52.2, -54.2, -56.2]) {
        place(x, c.y, z, 1.25, 0.55, desk);
        place(x, c.y, z + 0.66, 0.51, 0.46, chair, 0.93);
      }
    }
    place(-24.8, c.y, -58.6, 0.93, 0.64, (x,y,z,w,d) => {
      box('wood', w, 1.03, d, x, y, z);
      box('brass', w + 0.06, 0.05, d + 0.06, x, y + 1.03, z);
    });
    ribbedPanel(-22, c.y, -59.76, 10.8, 2.72, 1, 'verdigris', 'walnut');
    presentation(-22, c.y + 1.22, -59.52, 4.5, 1.27);
    pendant(-22, c.y + 2.63, -54.65, 1.10, 0xffebd6, 38);
    const fountain = (x, y, z) => {
      batch.add('sandstone', new THREE.CylinderGeometry(2.14, 2.24, 0.36, 28), { x, y: y + 0.18, z });
      batch.add('sandstone', new THREE.TorusGeometry(2.03, 0.135, 7, 28), { x, y: y + 0.41, z, rx: Math.PI / 2 });
      batch.add('water', new THREE.CircleGeometry(1.99, 28), { x, y: y + 0.376, z, rx: -Math.PI / 2 });
      batch.add('sandstone', new THREE.CylinderGeometry(0.2, 0.42, 0.95, 16), { x, y: y + 0.75, z });
      batch.add('brass', new THREE.SphereGeometry(0.12, 10, 8), { x, y: y + 1.27, z });
    };
    place(8.7, q.y, -43.85, 4.48, 4.48, fountain);
    pendant(-12, a.y + 2.63, -27.58, 0.78, 0xffcb92, 42);
    pendant(14.6, m.y + 2.65, -28.65, 0.68, 0xffcd9c, 44);
    pendant(22.2, m.y + 2.65, -28.65, 0.68, 0xffcd9c, 44);
    place(-7.3, a.y, -30.7, 0.72, 0.72, planter);
    place(27.1, m.y, -30.31, 0.72, 0.72, planter);
    light(-17.9, a.y + 2.66, -28.75);
    for (const x of [-25.4, -18.7]) light(x, c.y + 2.68, -55.3, 0xffe4c6, 53);
  }
  if (id === 'TH') {
    const lab = plan.ENV_LAB, faculty = plan.FACULTY_ROOMS;
    flooring('terrazzo', 61.9, lab.y, -28.5, 31.4, 14.6);
    flooring('terrazzo', 58.0, faculty.y, -28.55, 23.4, 14.3);
    floorBorder('verdigris', 61.9, lab.y, -28.5, 30.95, 14.2);
    ribbedPanel(55.5, faculty.y, -35.72, 14.1, 2.6, 1, 'verdigris');
    floorBorder('brass', 57.8, faculty.y, -32.15, 12.2, 5.6);
    place(49.6, faculty.y, -34.5, 0.73, 0.73, planter);
    for (const x of [49, 52, 55.2, 58.4]) {
      place(x, lab.y, -32.9, 1.94, 0.94, (px, y, z, w, d) => {
        desk(px, y, z, w, d, 'terrazzo');
        monitor(px - 0.42, y + 0.82, z - 0.16);
        for (const [dx, h] of [[0.18, 0.17], [0.39, 0.24], [0.64, 0.12]]) {
          batch.add('glassPlain', new THREE.CylinderGeometry(0.056, 0.077, h, 8), { x: px + dx, y: y + 0.815 + h / 2, z });
          batch.add('teal', new THREE.CylinderGeometry(0.04, 0.054, h * 0.54, 8), { x: px + dx, y: y + 0.82 + h * 0.27, z });
        }
      });
      place(x, lab.y, -31.9, 0.54, 0.47, chair, 0.9);
    }
    place(54, faculty.y, -33.45, 2.45, 0.9, lounge);
    place(60.4, faculty.y, -33.45, 2.45, 0.9, lounge);
    place(58.6, faculty.y, -32.05, 1.68, 0.66, (x,y,z,w,d) => {
      box('wood', w, 0.36, d, x, y, z);
      box('marble', w + 0.04, 0.075, d + 0.04, x, y + 0.36, z);
    });
    for (const x of [51, 54, 57, 60]) frame(x, faculty.y + 1.41, -35.48, 1.27, 0.92, archStudy);
    for (const x of [50.3, 56.3, 62.3]) light(x, lab.y + 2.74, -30.8, 0xffead0, 50);
    pendant(58, faculty.y + 2.71, -32.9, 1.04, 0xffcc95, 53);
  }
  if (id === 'IT') {
    const lobby = plan.IT_LOBBY;
    flooring('marble', -66, lobby.y, -48.62, 21.5, 12.91);
    floorBorder('verdigris', -66, lobby.y, -48.5, 20.95, 12.3);
    batch.add('verdigris', new THREE.RingGeometry(1.72, 1.83, 42), {
      x: -66, y: lobby.y + 0.026, z: -46.3, rx: -Math.PI / 2,
    });
    pendant(-66.0, lobby.y + 2.67, -46.3, 1.48, 0xe0efff, 54);
    pendant(-66.0, lobby.y + 2.86, -46.3, 0.96, 0xffe1bb, 31);
    place(-56.9, lobby.y, -44.25, 0.85, 0.85, planter);
    place(-75.8, lobby.y, -44.95, 0.9, 0.9, planter);
    place(-59, lobby.y, -45.0, 3.2, 0.8, (x, y, z, w, d) => {
      box('blackSteel', w, 0.95, d, x, y, z);
      box('marble', w + 0.09, 0.09, d + 0.07, x, y + 0.95, z);
      box('teal', w - 0.16, 0.023, 0.024, x, y + 0.19, z + d / 2 + 0.01);
      monitor(x + 0.58, y + 1.04, z - 0.105);
    });
    place(-73.9, lobby.y, -45.55, 3.27, 0.88, lounge);
    place(-71.55, lobby.y, -43.35, 2.69, 0.83, lounge);
    light(-60.2, lobby.y + 2.72, -47.8, 0xdaf0ff, 52);
    for (const node of Object.values(plan).filter((n) => n.kind === 'room')) {
      const y = node.y;
      flooring('terrazzo', -66.0, y, -48.3, 21.5, 12.3);
      const lab = node.id === 'IT_201' || node.id === 'IT_401';
      if (lab) {
        for (const x of [-74.65, -69.65, -66.95, -64.3]) {
          for (const z of [-50.2, -47.35, -44.5]) {
            place(x, y, z, 1.85, 0.79, (px, py, pz, w, d) => {
              desk(px, py, pz, w, d, 'blackSteel');
              for (const dx of [-0.27, 0.28]) monitor(px + dx, py + 0.815, pz - 0.17, 0.49);
              box('metal', 0.53, 0.026, 0.18, px, py + 0.816, pz + 0.18);
              box('blackSteel', 0.25, 0.62, 0.51, px + 0.66, py, pz - 0.04);
              box('teal', 0.016, 0.41, 0.025, px + 0.67, py + 0.067, pz + 0.229);
            });
            place(x, y, z + 0.72, 0.52, 0.46, chair, 0.94);
          }
        }
        for (const x of [-57.94, -56.52]) place(x, y, -51.68, 0.82, 0.92, (px, py, pz, w, d) => {
          box('blackSteel', w, 2.06, d, px, py, pz);
          box('glassPlain', w - 0.08, 1.95, 0.038, px, py + 0.045, pz + 0.468);
          for (let slot = 0; slot < 10; slot++) {
            box('metal', w * 0.78, 0.07, 0.022, px, py + 0.15 + slot * 0.175, pz + 0.478);
            box(slot % 3 ? 'teal' : 'amber', 0.11, 0.028, 0.031, px + 0.22, py + 0.17 + slot * 0.175, pz + 0.49);
          }
        }, 2.06);
        place(-68.3, y, -53.05, 5.6, 0.3, (x,py,z,w) => {
          ribbedPanel(x, py, z, w, 2.63, 1, 'acoustic', 'blackSteel');
          box('teal', w - 0.12, 0.047, 0.031, x, py + 2.57, z + 0.17);
          presentation(x, py + 0.71, z + 0.182, 4.4, 1.77, true);
        }, 2.63);
        // Low architectural lighting at the outer rows gives the benches a continuous horizon.
        for (const x of [-75.41, -60.91]) box('teal', 0.042, 0.032, 8.5, x, y + 0.03, -47.7);
      } else if (node.id === 'IT_301') {
        for (const x of [-72.7, -70.3, -67.9, -65.5, -57.5]) {
          for (const z of [-50.2, -47.25, -44.5]) {
            place(x, y, z, 1.75, 0.55, desk);
            place(x, y, z + 0.64, 0.48, 0.43, chair, 0.93);
          }
        }
        place(-62.4, y, -52.55, 1.10, 0.73, (x,py,z,w,d) => box('wood', w, 1.04, d, x, py, z));
        place(-73.5, y, -52.7, 5.95, 0.34, (x,py,z,w) => {
          ribbedPanel(x, py, z, w, 2.66, 1, 'acoustic');
          presentation(x, py + 0.67, z + 0.184, 4.74, 1.83, true);
        }, 2.66);
      } else {
        for (const [x, z] of [[-73.1, -48.1], [-68.8, -45.2], [-63.8, -50.45], [-57.2, -44.1]]) {
          place(x, y, z, 2.35, 0.89, desk);
          place(x - 0.52, y, z + 0.74, 0.48, 0.46, chair, 0.9);
          place(x + 0.52, y, z + 0.74, 0.48, 0.46, chair, 0.9);
        }
        place(-73.8, y, -43.3, 2.41, 0.83, lounge);
        place(-74.65, y, -52.78, 3.65, 0.29, (x,py,z,w) => {
          ribbedPanel(x, py, z, w, 2.53, 1, 'verdigris');
          presentation(x, py + 0.7, z + 0.166, 2.95, 1.38, true);
        }, 2.56);
        pendant(-72.47, y + 2.67, -45.5, 0.91, 0xffe4c3, 38);
      }
      light(-71.9, y + 2.72, -48.7, 0xdeedff, 56);
      light(-63.6, y + 2.72, -47.3, 0xffd6ad, 53);
    }
  }
  if (id === 'AUX') {
    const foyer = plan.AUX_FOYER, library = plan.LIBRARY, hall = plan.AUDITORIUM;
    flooring('marble', -52.1, foyer.y, 44.12, 11.45, 7.43);
    flooring('terrazzo', -54.0, library.y, 33.0, 15.55, 13.6);
    flooring('terrazzo', -71.1, hall.y, 48.96, 25.1, 25.5);
    place(-73.0, hall.y, 58.0, 12.95, 3.15, (x,y,z,w,d) => box('wood', w, 0.65, d, x, y, z), 0.65);
    ribbedPanel(-73, hall.y + 0.64, 61.66, 15.2, 3.2, -1, 'merlot', 'walnut');
    presentation(-73, hall.y + 1.25, 61.41, 9.0, 1.95, false, -1);
    // Pleated side curtains and gold valance above the stage.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        box('merlot', 0.21, 3.6, 0.23, -73 + side * (4.7 + i * 0.19), hall.y + 0.65, 61.04 + 0.13 * (i % 2));
      }
    }
    box('merlot', 13, 0.7, 0.21, -73, hall.y + 3.65, 60.95);
    box('brass', 13, 0.056, 0.24, -73, hall.y + 3.63, 60.93);
    // The front edge and fluted surround make the stage readable from the aisle.
    box('amber', 12.91, 0.045, 0.033, -73.0, hall.y + 0.54, 56.42);
    floorBorder('brass', -54, library.y, 33, 14.95, 13.0);
    place(-54.5, library.y, 36.8, 3.22, 0.94, (x,y,z,w,d) => {
      desk(x, y, z, w, d, 'walnut');
      box('brass', w - 0.2, 0.056, 0.061, x, y + 0.9, z);
      for (const direction of [-1, 1]) box('opal', 0.545, 0.056, 0.224, x + direction * 0.77, y + 0.95, z);
    });
    for (const x of [-80,-79.2,-78.4,-77.6,-76.8,-75.1,-74.3,-73.5,-72.7,-71.9,-71.1,-68.9,-68.1,-67.3,-66.5,-65.7,-64.9,-64.1,-63.3]) {
      for (const z of [39.3,40.65,42,43.35,44.7,47.6,48.95,50.3,51.65,53]) place(x, hall.y, z, 0.65, 0.68, chair, 0.93);
    }
    for (const x of [-59.8, -57.8, -48.8]) place(x, library.y, 33, 0.84, 6.2, (px, y, z, w, d) => {
      box('wood', w, 2.18, 0.07, px, y, z + d / 2 - 0.048);
      for (const dz of [-2.93, 2.93]) box('wood', w, 2.18, 0.085, px, y, z + dz);
      for (let k = 0; k < 5; k++) {
        box('wood', w, 0.075, d, px, y + 0.42 * k, z);
        for (let slot = 0; slot < 12; slot++) box(slot % 3 ? 'linen' : 'upholstery',
          0.56, 0.23 + slot % 3 * 0.033, 0.21, px, y + 0.42 * k + 0.083, z - 2.75 + slot * 0.47);
      }
    }, 2.18);
    light(-54.4, library.y + 2.67, 33.45, 0xffe2ad, 55);
    pendant(-72.0, hall.y + 2.82, 49.23, 1.88, 0xffca98, 66);
    pendant(-72.0, hall.y + 2.82, 53.33, 1.46, 0xffdbb5, 54);
  }
  if (id === 'CAF') {
    const cafe = plan.CAFETERIA;
    flooring('terrazzo', -56, cafe.y, 0, 15.28, 15.21);
    floorBorder('verdigris', -56, cafe.y, 0, 14.76, 14.48);
    ribbedPanel(-58.0, cafe.y, -7.56, 8.34, 2.62, 1, 'verdigris');
    place(-62.5, cafe.y, 6.85, 0.84, 0.84, planter);
    place(-50.5, cafe.y, 6.77, 0.84, 0.84, planter);
    place(-62.25, cafe.y, 0, 1.75, 12.5, (x, y, z, w, d) => {
      box('wood', w, 0.99, d, x, y, z);
      box('marble', w + 0.11, 0.08, d + 0.09, x, y + 0.99, z);
      box('brass', 0.028, 0.02, d - 0.12, x + w / 2 + 0.025, y + 0.73, z);
    });
    for (const [x, z] of [[-58, -5], [-58, 5], [-52, -5], [-52, 5], [-55, -2.5], [-55, 2.5]]) {
      place(x, cafe.y, z, 1.22, 1.22, (px, y, pz) => {
        batch.add('marble', new THREE.CylinderGeometry(0.59, 0.59, 0.065, 16), { x: px, y: y + 0.75, z: pz });
        batch.add('blackSteel', new THREE.CylinderGeometry(0.074, 0.23, 0.72, 12), { x: px, y: y + 0.36, z: pz });
      });
      for (const d of [-0.84, 0.84]) place(x, cafe.y, z + d, 0.49, 0.44, chair, 0.93);
    }
    light(-59.6, cafe.y + 2.62, 0.2, 0xffbf8b, 58);
    pendant(-53.2, cafe.y + 2.62, 1.5, 1.08, 0xffdbb1, 49);
  }

  const interior = batch.build(mats, { name: `${id}:Interiors`, noShadow: ['glassPlain', 'frost', 'opal', 'water', 'marble', 'terrazzo'] });
  interior.userData.cutawayRole = 'interior';
  for (const mesh of interior.children) {
    if (!mesh.name.endsWith(':blackSteel') && !mesh.name.endsWith(':glassPlain')) continue;
    const stroke = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 22),
      new THREE.LineBasicMaterial({ color: 0x132b35, transparent: true, opacity: 0.16, depthWrite: false }));
    mesh.add(stroke);
  }
  group.add(interior);
  out.interiorColliders.push(...blockers);
  out.fixtures.push(...fixtures.map((fixture) => ({ ...fixture, building: id })));
}

/* ------------------------------------------------------------------------- */
/* Fade helpers (occluding buildings become see-through)                      */
/* ------------------------------------------------------------------------- */
function collectMaterials(group) {
  const mats = new Set(), walls = new Set(), roofs = new Set(), roofMeshes = [];
  const visit = (object, role) => {
    let nextRole = object.userData.cutawayRole || role;
    if (/:(roof|roofWood|copper)$/.test(object.name)) nextRole = 'roof';
    if (object.isMesh || object.isLine) {
      if (nextRole === 'roof') roofMeshes.push(object);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        material.userData.orig = { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite };
        if (nextRole === 'roof') {
          roofs.add(material);
        } else {
          material.clipShadows = true;
          mats.add(material);
          if (nextRole === 'wall') walls.add(material);
        }
      }
    }
    for (const child of object.children) visit(child, nextRole);
  };
  visit(group, 'wall');
  return { mats, walls, roofs, roofMeshes };
}

function applyFade(materials, opacity) {
  const faded = opacity < 0.995;
  for (const material of materials) {
    const original = material.userData.orig;
    const transparent = original.transparent || faded;
    if (material.transparent !== transparent) {
      material.transparent = transparent;
      material.needsUpdate = true;
    }
    material.opacity = original.opacity * opacity;
    material.depthWrite = faded ? false : original.depthWrite;
  }
}

function updateFade(rec, dt) {
  const clipping = Number.isFinite(rec.ceiling);
  const top = rec.box.max.y + 0.1;
  const height = Number.isFinite(rec.cutHeight) ? rec.cutHeight : top;
  const desired = clipping ? rec.ceiling : top;
  rec.cutHeight = height + (desired - height) * (1 - Math.exp(-dt * 6));
  rec.cutPlane.constant = rec.cutHeight;
  const planes = clipping || rec.cutHeight < top - 0.015 ? rec.clippingPlanes : null;
  for (const material of rec.mats) {
    if (material.clippingPlanes === planes) continue;
    material.clippingPlanes = planes;
    material.needsUpdate = true;
  }
  const next = (from, to) => Math.abs(to - from) < 0.004 ? to : from + (to - from) * (1 - Math.exp(-dt * 7));
  const wall = next(rec.fade, rec.target);
  const roof = next(rec.roofFade, clipping ? 0.05 : rec.target);
  if (wall !== rec.fade) applyFade(rec.walls, wall);
  if (roof !== rec.roofFade) {
    applyFade(rec.roofs, roof);
    for (const mesh of rec.roofMeshes) mesh.castShadow = roof > 0.92;
  }
  rec.fade = wall;
  rec.roofFade = roof;
}

/* ------------------------------------------------------------------------- */
/* Public entry point                                                         */
/* ------------------------------------------------------------------------- */
export function buildCampus(scene, graph, textures) {
  const pal = makePalette(textures);
  const root = new THREE.Group();
  root.name = 'Campus';
  scene.add(root);
  const out = { clocks: [], signs: [], fixtures: [], interiorColliders: [], elevator: null, clockMaterial: null, itGlass: null };

  const builders = { MB: buildMainBuilding, TH: buildTalpurHouse, IT: buildITTower, AUX: buildAuxiliary, CAF: buildCafeteria };
  const buildings = new Map();
  const pickables = [];
  for (const [id, fn] of Object.entries(builders)) {
    const { group, mats } = fn(pal, out);
    furnishInteriors(id, graph, group, pal, out);
    const stairs = graph.edges.filter((edge) => edge.type === 'stairs' && graph.node(edge.a).building === id);
    const staircaseMaterials = {
      concrete: (mats.concrete || pal.concrete).clone(),
      metal: pal.blackSteel.clone(), timber: pal.wood.clone(),
      nosing: new THREE.MeshStandardMaterial({ color: 0xd1b381, roughness: 0.58, metalness: 0.21 }),
    };
    for (const edge of stairs) {
      const staircase = createDetailedStaircase(graph, edge, staircaseMaterials, out.signs);
      staircase.userData.cutawayRole = 'interior';
      group.add(staircase);
    }
    group.userData.buildingId = id;
    group.traverse((o) => { if (o.isMesh) { o.userData.buildingId = id; pickables.push(o); } });
    root.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    buildings.set(id, {
      id, group, box, ...collectMaterials(group), fade: 1, roofFade: 1, target: 1, ceiling: Infinity, cutHeight: Infinity,
      cutPlane, clippingPlanes: [cutPlane], windowMat: mats.window || null,
    });
  }

  const grounds = buildGrounds(root, graph, textures, pal);

  // Colliders for manual (WASD) walking: building footprints + grounds props
  const colliders = [
    { type: 'box', x0: -38.6, x1: 38.6, z0: -60.8, z1: -15.4 },
    { type: 'box', x0: 45.2, x1: 78.8, z0: -36.8, z1: -16.2 },
    { type: 'box', x0: -78.2, x1: -53.8, z0: -63.2, z1: -38.4 },
    { type: 'box', x0: -84.8, x1: -41.8, z0: 24.2, z1: 62.8 },
    { type: 'box', x0: -66.2, x1: -45.8, z0: -10.2, z1: 10.2 },
    ...grounds.colliders,
  ];

  // Reuse a small light pool so indoor lamps don't inflate the shader's light budget.
  const lights = Array.from({ length: 3 }, () => {
    const light = new THREE.PointLight(0xffd3a1, 0, 14, 2);
    root.add(light);
    return light;
  });
  let interiorIntensity = 0.75;
  let clockTime = 11.0, clockTarget = 11.0;
  const CLOCK_TIMES = { day: 11 + 5 / 60, golden: 17 + 45 / 60, night: 21 + 20 / 60 };

  const campus = {
    root, buildings, pickables, colliders, grounds,
    elevator: out.elevator,
    labelObjects: [...out.signs, ...grounds.signs],
    crowd: grounds.crowd,
    interiorColliders: out.interiorColliders,

    /** Night / golden-hour lighting response (windows, signs, lamps, city). */
    applyLighting(state) {
      const night = state.night, golden = state.golden;
      interiorIntensity = 0.78 + golden * 0.25 + night * 0.52;
      for (const rec of buildings.values()) if (rec.windowMat) rec.windowMat.emissiveIntensity = night * 1.25 + golden * 0.12;
      if (out.itGlass) {
        out.itGlass.emissiveIntensity = 0.1 + night * 1.5 + golden * 0.25;
        out.itGlass.opacity = 0.45 - 0.22 * night;
      }
      if (out.clockMaterial) out.clockMaterial.emissiveIntensity = night * 0.9;
      for (const s of out.signs) s.material.emissiveIntensity = 0.1 + night * 1.0;
      if (out.elevator) out.elevator.material.emissiveIntensity = 0.15 + night * 0.8;
      grounds.applyLighting(state);
      clockTarget = CLOCK_TIMES[state.mode] ?? clockTarget;
    },

    setWetness(w) { grounds.setWetness(w); },

    /** Set desired opacity for a building (1 = solid). Smoothed in update(). */
    setFadeTarget(id, opacity, ceiling = Infinity) {
      const rec = buildings.get(id);
      rec.target = opacity;
      rec.ceiling = ceiling;
    },

    update(dt, elapsed, camera) {
      for (const rec of buildings.values()) updateFade(rec, dt);
      const candidates = out.fixtures.flatMap((fixture) => {
        const rec = buildings.get(fixture.building);
        const distance = camera.position.distanceToSquared(fixture);
        if (distance >= 48 ** 2 || fixture.y > rec.cutHeight) return [];
        const indoor = Number.isFinite(rec.ceiling);
        if (indoor && fixture.y < rec.ceiling - BUILDINGS[fixture.building].floorH) return [];
        return [{ fixture, score: distance - (indoor ? 230 : 0) }];
      }).sort((a, b) => a.score - b.score).slice(0, lights.length).map(({ fixture }) => fixture);
      const pending = candidates.filter((fixture) => !lights.some((light) => light.userData.fixture === fixture));
      const ease = 1 - Math.exp(-dt * 9);
      for (const light of lights) {
        let fixture = light.userData.fixture;
        if (fixture && !candidates.includes(fixture)) {
          // Dim a lamp before moving it to keep doorway transitions from flashing.
          light.intensity *= 1 - ease;
          if (light.intensity > 0.6) continue;
          fixture = null;
          light.userData.fixture = null;
        }
        if (!fixture && pending.length) {
          fixture = pending.shift();
          light.userData.fixture = fixture;
          light.color.setHex(fixture.color);
          light.position.set(fixture.x, fixture.y, fixture.z);
        }
        light.intensity += ((fixture ? fixture.strength * interiorIntensity : 0) - light.intensity) * ease;
      }
      if (Math.abs(clockTarget - clockTime) > 1e-3) clockTime += (clockTarget - clockTime) * Math.min(1, dt * 1.5);
      const h = clockTime % 12, mnt = (clockTime % 1) * 60;
      for (const c of out.clocks) {
        c.hour.rotation.z = -(h / 12) * Math.PI * 2;
        c.minute.rotation.z = -(mnt / 60) * Math.PI * 2;
      }
      grounds.update(dt, elapsed, camera);
    },
  };
  return campus;
}
