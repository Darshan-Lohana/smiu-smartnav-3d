/**
 * builderKit.js — small procedural-geometry toolkit used by the campus builder.
 *  • GeoBatch   : collect transformed geometries per material and merge them
 *                 into ONE mesh per material (keeps draw calls low).
 *  • worldBox   : BoxGeometry with world-scaled UVs (textures don't stretch).
 *  • hipRoof    : hipped roof (Victorian / colonial roofs).
 *  • archPanel  : wall bay with a round or pointed (Gothic) arch opening.
 *  • stairFlight: straight flight of steps.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Box with UVs scaled so `tex` metres = one texture repeat (tex can be [u, v]). */
export function worldBox(w, h, d, tex = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const [tu, tv] = Array.isArray(tex) ? tex : [tex, tex];
  const uv = g.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = faces[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * fu) / tu, (uv.getY(k) * fv) / tv);
    }
  }
  return g;
}

/** Scale every UV of a geometry (for shape / extrude geometries in metres). */
export function scaleUV(g, su, sv = su) {
  const uv = g.attributes.uv;
  if (!uv) return g;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

export class GeoBatch {
  constructor() { this.parts = new Map(); }

  /** Add a geometry (cloned) with an optional transform. */
  add(key, geometry, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.clearGroups();
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    g.applyMatrix4(_m);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return this;
  }

  /** Axis-aligned (optionally y-rotated) box; (x, z) = centre, y = bottom. */
  box(key, w, h, d, x, y, z, { ry = 0, tex = 2 } = {}) {
    return this.add(key, worldBox(w, h, d, tex), { x, y: y + h / 2, z, ry });
  }

  /** Box spanning two corners in x/z (bottom y0, top y1). */
  span(key, x0, x1, y0, y1, z0, z1, opts = {}) {
    return this.box(key, Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0), (x0 + x1) / 2, y0, (z0 + z1) / 2, opts);
  }

  /** Merge into a Group with one mesh per material key. */
  build(materials, { name = 'batch', noShadow = [], noReceive = [] } = {}) {
    const group = new THREE.Group();
    if (this.walls) group.userData.walls = this.walls;
    group.name = name;
    for (const [key, geos] of this.parts) {
      const mat = materials[key];
      if (!mat) throw new Error(`GeoBatch: no material for key "${key}"`);
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${name}:${key}`;
      mesh.castShadow = !noShadow.includes(key);
      mesh.receiveShadow = !noReceive.includes(key);
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

/**
 * Hipped roof over an L (x) × W (z) rectangle, base at y=0, apex height H.
 * UVs are in metres / tex.
 */
export function hipRoof(L, W, H, tex = 3) {
  if (W > L) {
    const g = hipRoof(W, L, H, tex);
    g.rotateY(Math.PI / 2);
    return g;
  }
  const r = (L - W) / 2, hl = L / 2, hw = W / 2;
  const P = [];
  const U = [];
  const slope = Math.hypot(hw, H);
  const tri = (a, b, c, ua, ub, uc) => { P.push(...a, ...b, ...c); U.push(...ua, ...ub, ...uc); };
  const A = [-hl, 0, hw], B = [hl, 0, hw], C = [r, H, 0], D = [-r, H, 0];
  const E = [hl, 0, -hw], F = [-hl, 0, -hw];
  // south slope (+z)
  tri(A, B, C, [-hl / tex, 0], [hl / tex, 0], [r / tex, slope / tex]);
  tri(A, C, D, [-hl / tex, 0], [r / tex, slope / tex], [-r / tex, slope / tex]);
  // north slope (-z)
  tri(E, F, D, [-hl / tex, 0], [hl / tex, 0], [r / tex, slope / tex]);
  tri(E, D, C, [-hl / tex, 0], [r / tex, slope / tex], [-r / tex, slope / tex]);
  // east hip (+x)
  const hs = Math.hypot(hl - r, H);
  tri(B, E, C, [-hw / tex, 0], [hw / tex, 0], [0, hs / tex]);
  // west hip (-x)
  tri(F, A, D, [-hw / tex, 0], [hw / tex, 0], [0, hs / tex]);
  // soffit (underside)
  tri(A, F, E, [0, 0], [0, 1], [1, 1]);
  tri(A, E, B, [0, 0], [1, 1], [1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  return g;
}

/** Square pyramid (spires, pavilion roofs): side s, height h, base at y=0. */
export function pyramid(s, h) {
  const g = new THREE.ConeGeometry(s / Math.SQRT2, h, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, h / 2, 0);
  return g;
}

/** Points of an arch outline from the left springing point to the right one. */
export function archCurve(ow, springY, k = 0.5, segments = 10) {
  // k = 0.5 → semicircle; k = 1 → equilateral pointed (Gothic) arch
  const R = Math.max(k, 0.5) * ow;
  const cL = -ow / 2 + R;
  const thA = Math.acos(THREE.MathUtils.clamp((ow / 2 - R) / R, -1, 1));
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = Math.PI + (thA - Math.PI) * (i / segments);
    pts.push(new THREE.Vector2(cL + R * Math.cos(t), springY + R * Math.sin(t)));
  }
  const cR = ow / 2 - R;
  for (let i = 1; i <= segments; i++) {
    const t = (Math.PI - thA) * (1 - i / segments);
    pts.push(new THREE.Vector2(cR + R * Math.cos(t), springY + R * Math.sin(t)));
  }
  return pts;
}

/**
 * Wall bay (w × h, thickness d) with an arch opening of width ow springing at
 * springY. Opening reaches the floor (arcade). Built in the XY plane, centred
 * on x, base at y=0, thickness centred on z.
 */
export function archPanel(w, h, d, ow, springY, k = 0.5, tex = 2) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-ow / 2, 0);
  for (const p of archCurve(ow, springY, k)) s.lineTo(p.x, p.y);
  s.lineTo(ow / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -d / 2);
  return scaleUV(g, 1 / tex);
}

/** Flat arched window pane (rect + arched head) facing +z, base at y=0. */
export function archWindow(w, h, k = 0.5) {
  const springY = h - Math.max(k, 0.5) * w * 0.9;
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  for (const p of archCurve(w, springY, k, 8)) s.lineTo(p.x, p.y);
  s.lineTo(w / 2, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s, 1);
}

/** Straight stair flight rising `rise` over `run` towards -z (width along x). */
export function stairFlight(width, run, rise, steps = 12, tex = 2) {
  const geos = [];
  const sd = run / steps, sh = rise / steps;
  for (let i = 0; i < steps; i++) {
    const g = worldBox(width, sh * (i + 1), sd, tex);
    g.translate(0, (sh * (i + 1)) / 2, -sd * (i + 0.5));
    geos.push(g.toNonIndexed());
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  return merged;
}

/** Extruded vertical slab from a 2D outline in the XZ plane (points [x, z]). */
export function extrudeXZ(points, height, tex = 2) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return scaleUV(g, 1 / tex);
}
