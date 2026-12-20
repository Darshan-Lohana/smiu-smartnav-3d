/**
 * campusGrounds.js — everything between the buildings:
 * lawns, plazas, walkways (generated from the graph edges), fountain, monument,
 * palm & neem trees, hedges, benches, street lamps (+ night lighting),
 * perimeter walls & gates, directional signage, road traffic, parking,
 * the Karachi city backdrop, and the crowd system used by dynamic events.
 */
import * as THREE from 'three';
import { BUILDINGS, CAMPUS_BOUNDS, EVENTS, TERRAIN } from './campusData.js';
import { GeoBatch, worldBox, pyramid, archPanel, scaleUV } from './builderKit.js';
import { mulberry32, makeTextTexture } from './textures.js';

const OUTDOOR = (e) => TERRAIN[e.type].outdoor;

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function decalMat(map, color, layer, extra = {}) {
  return new THREE.MeshStandardMaterial({
    map, color, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 2, ...extra,
  });
}

/* ---------------- tree templates ---------------- */
function palmFrond(length, spread, lift) {
  const positions = [];
  const point = (t, side = 0, droop = 0) => [t * length, lift * Math.sin(Math.PI * t) - t * t * 0.55 - droop, side];
  for (let i = 0; i < 12; i++) {
    const a = i / 12, b = (i + 1) / 12;
    positions.push(...point(a, -0.018), ...point(a, 0.018), ...point(b, 0.014),
      ...point(a, -0.018), ...point(b, 0.014), ...point(b, -0.014));
    if (i === 0) continue;
    const out = spread * Math.sin(Math.PI * a ** 0.85);
    const tip = Math.min(1.06, a + 0.19);
    for (const sign of [-1, 1]) {
      const root = point(a, sign * 0.015), end = point(tip, sign * out, out * 0.36);
      const ridge = point(a + 0.1, sign * out * 0.5, out * 0.14);
      const base = point(a + 0.058, sign * 0.018);
      positions.push(...root, ...ridge, ...end, ...root, ...end, ...base);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function palmGeometries(rand) {
  const H = 7 + rand() * 3, bend = (rand() - 0.5) * 1.6;
  const trunk = scaleUV(new THREE.CylinderGeometry(0.175, 0.32, H, 10, 8), 1, H / 2.8);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + H / 2) / H;
    p.setX(i, p.getX(i) + bend * t * t);
  }
  trunk.translate(0, H / 2, 0);
  trunk.computeVertexNormals();
  const fronds = [];
  const n = 13;
  for (let k = 0; k < n; k++) {
    const upper = k % 3 === 0;
    const f = palmFrond((upper ? 2.05 : 2.8) + rand() * 0.7, 0.46 + rand() * 0.16, upper ? 1.6 : 0.7);
    f.rotateX((rand() - 0.5) * 0.36);
    f.rotateY((k / n) * Math.PI * 2 + rand() * 0.24);
    f.translate(bend, H - 0.12, 0);
    fronds.push(f);
  }
  return { trunk, fronds, top: H };
}

function neemGeometries(rand) {
  const H = 3.05 + rand() * 1.15;
  const trunk = new THREE.CylinderGeometry(0.17, 0.31, H, 9);
  trunk.translate(0, H / 2, 0);
  const branches = [trunk], leaves = [];
  const up = new THREE.Vector3(0, 1, 0);
  const base = new THREE.Vector3(0, H * 0.68, 0);
  const phase = rand() * Math.PI;
  for (let i = 0; i < 6; i++) {
    const a = phase + i * Math.PI / 3, d = i === 0 ? 0.35 : 1.25 + rand() * 0.7;
    const crown = new THREE.Vector3(Math.cos(a) * d, H + (i === 0 ? 2 : 0.65) + rand(), Math.sin(a) * d);
    const direction = crown.clone().sub(base);
    const branch = new THREE.CylinderGeometry(0.035, 0.105, direction.length(), 6);
    branch.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
    branch.translate((base.x + crown.x) / 2, (base.y + crown.y) / 2, (base.z + crown.z) / 2);
    branches.push(branch);
    for (const angle of [a, a + Math.PI / 2, a + Math.PI * 0.28]) {
      const card = new THREE.PlaneGeometry(3.7 + rand() * 0.65, 3.4 + rand() * 0.6);
      card.rotateX((rand() - 0.5) * 1.7);
      card.rotateY(angle);
      card.translate(crown.x, crown.y, crown.z);
      leaves.push(card);
    }
  }
  return { branches, leaves };
}

/* ---------------- crowd system (convocation / lunch rush) ---------------- */
class CrowdSystem {
  constructor(root, rand) {
    this.root = root;
    this.rand = rand;
    this.groups = new Map();
    this.bodyGeo = new THREE.CylinderGeometry(0.19, 0.27, 1.2, 8); this.bodyGeo.translate(0, 0.6, 0);
    this.headGeo = new THREE.SphereGeometry(0.15, 10, 8); this.headGeo.translate(0, 1.38, 0);
    this.capGeo = new THREE.BoxGeometry(0.44, 0.05, 0.44); this.capGeo.translate(0, 1.55, 0);
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    this.skin = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    this.capMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    this.dummy = new THREE.Object3D();
  }

  add(id, zones, count, kind, blocked) {
    const people = [];
    const total = zones.reduce((s, z) => s + z.r * z.r * z.factor, 0);
    let guard = 0;
    while (people.length < count && guard++ < count * 60) {
      let pickW = this.rand() * total, zone = zones[0];
      for (const z of zones) { pickW -= z.r * z.r * z.factor; if (pickW <= 0) { zone = z; break; } }
      const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * zone.r * 0.92;
      const x = zone.x + Math.cos(a) * d, z = zone.z + Math.sin(a) * d;
      if (blocked(x, z)) continue;
      if (people.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)) continue;
      people.push({ x, z, ry: this.rand() * Math.PI * 2, phase: this.rand() * 10, s: 0.92 + this.rand() * 0.16 });
    }
    const n = people.length;
    const body = new THREE.InstancedMesh(this.bodyGeo, this.mat, n);
    const head = new THREE.InstancedMesh(this.headGeo, this.skin, n);
    const meshes = [body, head];
    let cap = null;
    if (kind === 'graduates') { cap = new THREE.InstancedMesh(this.capGeo, this.capMat, n); meshes.push(cap); }
    const gowns = ['#1d2b64', '#22306e', '#5b1a2a', '#1a1a1a'];
    const clothes = ['#e9e4d8', '#3b82f6', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#f8fafc', '#0ea5e9', '#a16207'];
    const skins = ['#8d5524', '#c68642', '#e0ac69', '#a86b3c', '#7a4a26'];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const pal = kind === 'graduates' && this.rand() < 0.75 ? gowns : clothes;
      body.setColorAt(i, c.set(pal[Math.floor(this.rand() * pal.length)]));
      head.setColorAt(i, c.set(skins[Math.floor(this.rand() * skins.length)]));
    }
    for (const mesh of meshes) {
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.groups.set(id, { people, meshes, t: 0, target: 0 });
  }

  setActive(id, on) { const g = this.groups.get(id); if (g) g.target = on ? 1 : 0; }

  update(dt, elapsed) {
    const d = this.dummy;
    for (const g of this.groups.values()) {
      if (g.t === g.target && g.t === 0) continue;
      g.t += Math.sign(g.target - g.t) * Math.min(Math.abs(g.target - g.t), dt * 1.5);
      const vis = g.t > 0.001;
      g.meshes.forEach((m) => { m.visible = vis; });
      if (!vis) continue;
      const k = g.t * g.t * (3 - 2 * g.t);
      g.people.forEach((p, i) => {
        const bob = Math.abs(Math.sin(elapsed * 2.2 + p.phase)) * 0.05;
        d.position.set(p.x, bob, p.z);
        d.rotation.set(0, p.ry + Math.sin(elapsed * 0.7 + p.phase) * 0.35, Math.sin(elapsed * 1.3 + p.phase) * 0.03);
        d.scale.setScalar(p.s * k);
        d.updateMatrix();
        for (const m of g.meshes) m.setMatrixAt(i, d.matrix);
      });
      for (const m of g.meshes) m.instanceMatrix.needsUpdate = true;
    }
  }
}

/* ========================================================================= */
export function buildGrounds(root, graph, T, pal) {
  const rand = mulberry32(2024);
  const group = new THREE.Group();
  group.name = 'Grounds';
  root.add(group);
  const colliders = [];
  const { x0: CX0, x1: CX1, z0: CZ0, z1: CZ1 } = CAMPUS_BOUNDS;
  const inBuilding = (x, z, m = 0) => Object.values(BUILDINGS).some(({ footprint: f }) => x > f.x0 - m && x < f.x1 + m && z > f.z0 - m && z < f.z1 + m);
  const outdoorEdges = graph.edges.filter((edge) => OUTDOOR(edge) && !edge.doorway);
  const walkways = outdoorEdges.flatMap((edge) => {
    const points = graph.edgePolyline(edge);
    const width = edge.type === 'lawn' ? 1.7 : ['steps', 'ramp'].includes(edge.type) ? 2.6 : 4;
    return points.slice(1).flatMap((b, index) => {
      const a = points[index], length = Math.hypot(b.x - a.x, b.z - a.z);
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      return length > 0.01 && !inBuilding(x, z) ? [{ a, b, edge, length, width, x, z }] : [];
    });
  });
  const nearPath = (x, z, margin) => walkways.some(({ a, b, width }) => distToSeg(x, z, a.x, a.z, b.x, b.z) < margin + width / 2);
  const relief = (name, bumpScale) => ({
    bumpMap: T[`${name}Bump`], roughnessMap: T[`${name}Roughness`], bumpScale,
  });

  /* ---- materials ---- */
  const M = {
    grass: decalMat(T.grass, 0xffffff, 0, { roughness: 0.95 }),
    cityGround: new THREE.MeshStandardMaterial({ map: T.asphalt, color: 0x8a867e, roughness: 0.95, ...relief('asphalt', 0.018) }),
    plaza: decalMat(T.paving, 0xffffff, 4, relief('paving', 0.06)),
    path: decalMat(T.brickPaving, 0xffffff, 2, relief('brickPaving', 0.07)),
    lawnPath: decalMat(T.dirt, 0xffffff, 2),
    junction: decalMat(T.paving, 0xf3eee4, 3, relief('paving', 0.06)),
    asphalt: decalMat(T.asphalt, 0xffffff, 1, relief('asphalt', 0.03)),
    marking: decalMat(null, 0xd9d7c9, 5, { roughness: 0.78 }),
    roadEdge: decalMat(null, 0xb39b58, 5, { roughness: 0.78 }),
    water: new THREE.MeshStandardMaterial({ map: T.water, color: 0xbfe3ff, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.88 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.95, flatShading: true }),
    palmTrunk: new THREE.MeshStandardMaterial({ map: T.palmBark, color: 0xc9b598, roughness: 0.95 }),
    palmLeaf: new THREE.MeshStandardMaterial({ color: 0x426a39, roughness: 0.75, side: THREE.DoubleSide, flatShading: true }),
    palmCrown: new THREE.MeshStandardMaterial({ color: 0x587743, roughness: 0.79, side: THREE.DoubleSide, flatShading: true }),
    neemLeaf: new THREE.MeshStandardMaterial({ map: T.canopy, roughness: 0.83, alphaTest: 0.52, side: THREE.DoubleSide, flatShading: true }),
    hedge: new THREE.MeshStandardMaterial({ color: 0x35612a, roughness: 0.95, flatShading: true }),
    flowers: new THREE.MeshStandardMaterial({ color: 0xd9467a, roughness: 0.8, flatShading: true }),
    sandstone: pal.sandstone.clone(), brick: pal.brick.clone(), trim: pal.trim.clone(),
    metal: pal.metal.clone(), wood: pal.wood.clone(), concrete: pal.concrete.clone(), roof: pal.roof.clone(),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.5, metalness: 0.7 }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xfff2d6, emissive: 0xffd28a, emissiveIntensity: 0.2 }),
    city: new THREE.MeshStandardMaterial({ map: T.city, emissiveMap: T.cityEmissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 }),
    city2: new THREE.MeshStandardMaterial({ map: T.city, color: 0xb8c4cc, emissiveMap: T.cityEmissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.7, metalness: 0.2 }),
    city3: new THREE.MeshStandardMaterial({ map: T.city, color: 0xd9c9a8, emissiveMap: T.cityEmissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 }),
  };
  const wetMats = [M.grass, M.plaza, M.path, M.lawnPath, M.junction, M.asphalt, M.cityGround];
  wetMats.forEach((m) => { m.userData.base = { roughness: m.roughness, color: m.color.clone() }; });

  /* ---- ground planes ---- */
  const cityGround = new THREE.Mesh(scaleUV(new THREE.PlaneGeometry(1600, 1600), 160, 160), M.cityGround);
  cityGround.rotation.x = -Math.PI / 2;
  cityGround.position.y = -0.03;
  cityGround.receiveShadow = true;
  group.add(cityGround);
  const gw = CX1 - CX0, gd = CZ1 - CZ0;
  const grass = new THREE.Mesh(scaleUV(new THREE.PlaneGeometry(gw, gd), gw / 8, gd / 8), M.grass);
  grass.rotation.x = -Math.PI / 2;
  grass.position.set((CX0 + CX1) / 2, 0, (CZ0 + CZ1) / 2);
  grass.receiveShadow = true;
  group.add(grass);

  /* ---- plazas, walkways, junctions ---- */
  const deco = new GeoBatch();
  const plazaRect = (x0, x1, z0, z1, key = 'plaza') => deco.add(key, scaleUV(new THREE.PlaneGeometry(x1 - x0, z1 - z0), (x1 - x0) / 4, (z1 - z0) / 4), { x: (x0 + x1) / 2, y: 0.01, z: (z0 + z1) / 2, rx: -Math.PI / 2 });
  plazaRect(-46, 46, -17, -7);            // forecourt promenade
  plazaRect(-40.5, 40.5, -62.5, -17);     // Main Building apron
  plazaRect(-10, 10, 50, 72);             // gate plaza
  plazaRect(-78, -54, -41, -26);          // IT plaza
  plazaRect(-46, -36, 34, 54);            // auditorium plaza
  plazaRect(50, 74, -17, 0);              // Talpur courtyard
  plazaRect(-6, 6, -22, -14);             // porch apron
  deco.add('plaza', scaleUV(new THREE.CircleGeometry(10, 40), 5, 5), { x: 0, y: 0.012, z: 14, rx: -Math.PI / 2 });
  // Follow the same bends as navigation while leaving the doorway structures exposed.
  for (const [index, { a, b, edge, length, width, x, z }] of walkways.entries()) {
    const key = edge.type === 'lawn' ? 'lawnPath' : 'path';
    const g = scaleUV(new THREE.PlaneGeometry(length, width), length / 3, width / 3);
    deco.add(key, g, { x, y: 0.03 + index * 0.00015, z, rx: -Math.PI / 2, rz: Math.atan2(a.z - b.z, b.x - a.x) });
  }
  for (const n of graph.nodeList) {
    if (n.building || n.y > 0.01) continue;
    deco.add('junction', scaleUV(new THREE.CircleGeometry(2.3, 24), 1.2, 1.2), { x: n.x, y: 0.011, z: n.z, rx: -Math.PI / 2 });
  }
  // road & sidewalk outside the main gate, parking lot
  deco.add('asphalt', scaleUV(new THREE.PlaneGeometry(900, 16), 90, 1.6), { x: 0, y: 0.005, z: 84, rx: -Math.PI / 2 });
  deco.add('plaza', scaleUV(new THREE.PlaneGeometry(900, 3.5), 225, 1), { x: 0, y: 0.006, z: 74.25, rx: -Math.PI / 2 });
  for (let x = -440; x < 440; x += 9) {
    if (Math.abs(x) > 6) deco.add('marking', new THREE.PlaneGeometry(4.0, 0.14), { x, y: 0.012, z: 84, rx: -Math.PI / 2 });
  }
  for (const z of [77.6, 90.4]) {
    deco.add('roadEdge', new THREE.PlaneGeometry(900, 0.10), { x: 0, y: 0.013, z, rx: -Math.PI / 2 });
  }
  for (let z = 78.6; z < 91; z += 1.16) {
    deco.add('marking', new THREE.PlaneGeometry(3.65, 0.58), { x: 0, y: 0.014, z, rx: -Math.PI / 2 });
  }
  deco.add('asphalt', scaleUV(new THREE.PlaneGeometry(34, 36), 3.4, 3.6), { x: 69, y: 0.009, z: 50, rx: -Math.PI / 2 });
  for (let i = 0; i < 9; i++) {
    for (const z of [38.5, 61.5]) deco.add('marking', new THREE.PlaneGeometry(0.18, 5), { x: 54 + i * 3.4, y: 0.014, z, rx: -Math.PI / 2 });
  }
  group.add(deco.build(M, { name: 'Pavement', noShadow: ['plaza', 'path', 'lawnPath', 'junction', 'asphalt', 'marking', 'roadEdge'] }));

  /* ---- solid props: walls, gates, fountain, monument, benches, hedges ---- */
  const P = new GeoBatch();
  // MB courtyard lawn plots (on the plinth)
  for (const [x0, x1, z0, z1] of [[-24, -3, -48, -43.5], [3, 24, -48, -43.5], [-24, -3, -38.5, -34], [3, 24, -38.5, -34]]) {
    P.add('hedge', worldBox(x1 - x0, 0.1, z1 - z0), { x: (x0 + x1) / 2, y: 0.65, z: (z0 + z1) / 2 });
  }
  // perimeter wall with pillars (gaps for the main gate and the staff gate)
  const wallRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    P.add('brick', worldBox(len, 1.4, 0.5, 2), { x: cx, y: 0.7, z: cz, ry });
    P.add('sandstone', worldBox(len, 1.1, 0.45, 2.4), { x: cx, y: 1.95, z: cz, ry });
    P.add('trim', worldBox(len, 0.15, 0.62), { x: cx, y: 2.575, z: cz, ry });
    const n = Math.max(1, Math.round(len / 9));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      P.box('sandstone', 0.95, 3.0, 0.95, x, 0, z);
      P.box('trim', 1.15, 0.2, 1.15, x, 3.0, z);
    }
    colliders.push({ type: 'box', x0: Math.min(x0, x1) - 0.4, x1: Math.max(x0, x1) + 0.4, z0: Math.min(z0, z1) - 0.4, z1: Math.max(z0, z1) + 0.4 });
  };
  wallRun(CX0, CZ0, CX1, CZ0);
  wallRun(CX0, CZ0, CX0, CZ1);
  wallRun(CX0, CZ1, -8.5, CZ1);
  wallRun(8.5, CZ1, CX1, CZ1);
  wallRun(CX1, CZ0, CX1, 39);
  wallRun(CX1, 49, CX1, CZ1);
  // main gate: pillars, arch beam, open iron leaves, guard booth
  for (const sx of [-1, 1]) {
    P.box('sandstone', 2.2, 6.6, 2.2, sx * 7.6, 0, CZ1);
    P.box('brick', 2.35, 0.6, 2.35, sx * 7.6, 1.2, CZ1);
    P.box('brick', 2.35, 0.6, 2.35, sx * 7.6, 4.6, CZ1);
    P.box('trim', 2.6, 0.35, 2.6, sx * 7.6, 6.6, CZ1);
    P.add('roof', pyramid(2.4, 1.6), { x: sx * 7.6, y: 6.95, z: CZ1 });
    const angle = -sx * 1.2;
    const gateX = sx * (6.5 - 3.1 * Math.cos(1.2));
    const gateZ = CZ1 - 3.1 * Math.sin(1.2);
    const iron = (geometry, offset, y) => P.add('darkMetal', geometry, {
      x: gateX + offset * Math.cos(angle), y, z: gateZ - offset * Math.sin(angle), ry: angle,
    });
    const picket = worldBox(0.055, 2.43, 0.055);
    const finial = new THREE.ConeGeometry(0.052, 0.18, 4);
    for (const y of [0.23, 0.70, 2.2, 2.60]) iron(worldBox(6.18, 0.075, 0.095), 0, y);
    for (const edge of [-3.08, 3.08]) iron(worldBox(0.12, 2.55, 0.12), edge, 1.40);
    for (let k = -11; k <= 11; k++) {
      iron(picket, k * 0.25, 1.42);
      iron(finial, k * 0.25, 2.73);
    }
    const ring = new THREE.TorusGeometry(0.124, 0.024, 6, 16);
    for (let k = -8; k <= 8; k++) iron(ring, k * 0.333, 0.47);
    colliders.push({ type: 'box', x0: sx * 7.6 - 1.3, x1: sx * 7.6 + 1.3, z0: CZ1 - 1.3, z1: CZ1 + 1.3 });
  }
  P.add('sandstone', archPanel(13, 6.65, 1, 12.5, 0.15, 0.5), { y: 0.65, z: CZ1 });
  P.box('trim', 13.4, 0.25, 1.2, 0, 7.3, CZ1);
  // The furnished, open-entry booth is assembled in campusDetails.js.
  P.box('trim', 3.8, 0.3, 3.6, 12.5, 2.8, 63);
  // staff gate pillars
  for (const z of [38.3, 49.7]) { P.box('sandstone', 1.6, 4.2, 1.6, CX1, 0, z); P.add('roof', pyramid(1.8, 1.2), { x: CX1, y: 4.2, z }); }
  // fountain on the west lawn
  const FX = -20, FZ = 2;
  P.add('sandstone', new THREE.CylinderGeometry(4.3, 4.5, 0.65, 32, 1, true), { x: FX, y: 0.325, z: FZ });
  P.add('trim', new THREE.TorusGeometry(4.4, 0.18, 6, 40), { x: FX, y: 0.66, z: FZ, rx: Math.PI / 2 });
  P.add('sandstone', new THREE.CylinderGeometry(0.5, 0.7, 1.9, 12), { x: FX, y: 0.95, z: FZ });
  P.add('sandstone', new THREE.CylinderGeometry(1.5, 0.6, 0.45, 20), { x: FX, y: 2.1, z: FZ });
  colliders.push({ type: 'circle', x: FX, z: FZ, r: 4.8 });
  // foundation monument (1885) on the central plaza
  P.box('sandstone', 2.6, 1.0, 2.6, 7.2, 0, 7.2);
  P.box('trim', 2.0, 0.3, 2.0, 7.2, 1.0, 7.2);
  P.add('sandstone', new THREE.CylinderGeometry(0.35, 0.75, 6.0, 4), { x: 7.2, y: 4.3, z: 7.2, ry: Math.PI / 4 });
  P.add('metal', new THREE.ConeGeometry(0.4, 0.9, 4), { x: 7.2, y: 7.75, z: 7.2, ry: Math.PI / 4 });
  colliders.push({ type: 'circle', x: 7.2, z: 7.2, r: 1.9 });
  // hedges framing the central lawn (with gaps where paths cross)
  const hedgeLine = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(len / 0.5);
    let run = null;
    const flush = (endT) => {
      if (run === null) return;
      const t0 = run, t1 = endT;
      const ax = x0 + (x1 - x0) * t0, az = z0 + (z1 - z0) * t0, bx = x0 + (x1 - x0) * t1, bz = z0 + (z1 - z0) * t1;
      const l = Math.hypot(bx - ax, bz - az);
      if (l > 1) colliders.push({type:'box', x0: Math.min(ax,bx)-(ax===bx?0.4:0), x1: Math.max(ax,bx)+(ax===bx?0.4:0), z0: Math.min(az,bz)-(az===bz?0.4:0), z1: Math.max(az,bz)+(az===bz?0.4:0), y0:0, y1:0.9});
      if (l > 1) P.add('hedge', worldBox(l, 0.9, 0.8), { x: (ax + bx) / 2, y: 0.45, z: (az + bz) / 2, ry: Math.atan2(-(bz - az), bx - ax) });
      run = null;
    };
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const blocked = nearPath(x, z, 1.5) || Math.hypot(x, z - 14) < 11;
      if (blocked) flush(t); else if (run === null) run = t;
    }
    flush(1);
  };
  hedgeLine(-36, -5.5, 36, -5.5);
  hedgeLine(-36, 38.5, 36, 38.5);
  hedgeLine(-36, -5.5, -36, 38.5);
  hedgeLine(36, -5.5, 36, 38.5);
  // flower beds around the plaza ring
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    P.add('flowers', new THREE.CylinderGeometry(1.4, 1.5, 0.45, 14), { x: Math.cos(a) * 12.8, y: 0.22, z: 14 + Math.sin(a) * 12.8 });
  }
  // Bougainvillea borders either side of the gate path.
  const petals = new THREE.IcosahedronGeometry(0.21, 0);
  const flowers = mulberry32(1885);
  for (const side of [-1, 1]) {
    for (const z of [54, 55, 56, 57]) {
      const x = side * 5.9;
      P.box('hedge', 0.78, 0.52, 1.03, x, 0, z);
      for (let i = 0; i < 8; i++) {
        P.add('flowers', petals, { x: x + flowers() - 0.5, y: 0.46 + flowers() * 0.21, z: z + flowers() - 0.5, ry: i });
      }
    }
  }
  // benches beside walkways
  const bench = (x, z, ry) => {
    const w = ry % Math.PI ? 0.27 : 0.91, d = ry % Math.PI ? 0.91 : 0.27;
    colliders.push({ type: 'box', x0:x-w, x1:x+w, z0:z-d, z1:z+d, y0:0, y1:1.04 });
    P.add('wood', worldBox(1.8, 0.08, 0.5), { x, y: 0.48, z, ry });
    for (const y of [0.63,0.79,0.95]) {
      P.add('wood', worldBox(1.8, 0.125, 0.06), { x: x - Math.sin(ry)*0.24, y, z: z - Math.cos(ry)*0.24, ry });
    }
    for (const offset of [-0.73, 0.73]) {
      P.add('darkMetal', worldBox(0.065, 0.54, 0.07), {
        x: x + Math.cos(ry)*offset - Math.sin(ry)*0.25, y: 0.74,
        z: z - Math.sin(ry)*offset - Math.cos(ry)*0.25, ry });
    }
    for (const s of [-0.75, 0.75]) P.add('darkMetal', worldBox(0.08, 0.46, 0.45), { x: x + Math.cos(ry) * s, y: 0.23, z: z - Math.sin(ry) * s, ry });
  };
  [[-4.5, 30, 0], [4.5, 30, Math.PI], [-12, 10.5, Math.PI / 2], [12, 17.5, -Math.PI / 2], [54, -3, 0], [67, -3, 0],
    [-58, -36, Math.PI / 2], [-35, 40, -Math.PI / 2], [-4.5, 50, 0], [4.5, 50, Math.PI], [28, -9.5, Math.PI], [-28, -9.5, Math.PI]]
    .forEach(([x, z, r]) => bench(x, z, r));

  /* ---- street lamps ---- */
  const lampPos = [];
  for (const { a, b, edge, length } of walkways) {
    if (edge.type !== 'path' || length < 8) continue;
    const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
    const n = Math.max(1, Math.floor(length / 17));
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1), side = (i + edge.id) % 2 ? 1 : -1;
      const x = a.x + (b.x - a.x) * t - uz * 2.4 * side, z = a.z + (b.z - a.z) * t + ux * 2.4 * side;
      if ((Math.abs(x) < 4 && z > 52) || inBuilding(x, z, 1.5) || lampPos.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) continue;
      lampPos.push({ x, z });
    }
  }
  for (const [x, z] of [[-8.5, 56], [8.5, 56], [-8, 8], [8, 20], [-64, -28], [-68, -28], [56, -12], [68, -12], [-41, 47], [-41, 39]]) {
    if (!lampPos.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) lampPos.push({ x, z });
  }
  const pole = new THREE.CylinderGeometry(0.055, 0.085, 4.6, 8);
  const lampHead = new THREE.CylinderGeometry(0.285, 0.19, 0.53, 4);
  const L = new GeoBatch();
  for (const p of lampPos) {
    L.add('darkMetal', pole, { x: p.x, y: 2.3, z: p.z });
    L.add('darkMetal', new THREE.CylinderGeometry(0.22, 0.28, 0.5, 8), { x: p.x, y: 0.25, z: p.z });
    L.add('darkMetal', new THREE.ConeGeometry(0.39, 0.32, 4), { x: p.x, y: 5.04, z: p.z });
    L.add('darkMetal', new THREE.CylinderGeometry(0.245, 0.11, 0.17, 4), { x: p.x, y: 4.29, z: p.z });
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2;
      L.add('darkMetal', pole, { x: p.x + Math.sin(angle)*0.236, y: 4.62, z: p.z + Math.cos(angle)*0.236,
        sx: 0.24, sy: 0.13, sz: 0.24, rx: 0.17 * Math.cos(angle), rz: -0.17 * Math.sin(angle) });
    }
    L.add('bulb', lampHead, { x: p.x, y: 4.62, z: p.z });
    colliders.push({ type: 'circle', x: p.x, z: p.z, r: 0.3 });
  }
  group.add(L.build(M, { name: 'Lamps', noShadow: ['bulb'] }));
  const glowMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xffcf8a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const glows = [];
  for (const p of lampPos) {
    const s = new THREE.Sprite(glowMat);
    s.position.set(p.x, 4.62, p.z);
    s.scale.setScalar(3.2);
    group.add(s);
    glows.push(s);
  }
  const poolMat = new THREE.MeshBasicMaterial({ map: T.glow, color: 0xffb867, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  const pools = new GeoBatch();
  for (const p of lampPos) pools.add('pool', new THREE.PlaneGeometry(11, 11), { x: p.x, y: 0.05, z: p.z, rx: -Math.PI / 2 });
  const poolMesh = pools.build({ pool: poolMat }, { name: 'LightPools', noShadow: ['pool'], noReceive: ['pool'] });
  group.add(poolMesh);
  // real point lights at the busiest plazas (fixed count => no shader recompiles)
  const pointLights = [];
  for (const id of ['GATE_PLAZA', 'CENTRAL_PLAZA', 'MB_FORECOURT', 'IT_PLAZA', 'AUX_PLAZA', 'TALPUR_COURTYARD', 'NW_JUNCTION', 'NE_JUNCTION']) {
    const n = graph.node(id);
    let best = lampPos[0], bd = Infinity;
    for (const p of lampPos) { const d = Math.hypot(p.x - n.x, p.z - n.z); if (d < bd) { bd = d; best = p; } }
    const light = new THREE.PointLight(0xffd29a, 0, 34, 2);
    light.position.set(best.x, 4.4, best.z);
    group.add(light);
    pointLights.push(light);
  }
  // floodlights on the clock tower
  const floods = [];
  for (const sx of [-1, 1]) {
    const s = new THREE.SpotLight(0xffe2b0, 0, 70, 0.32, 0.6, 2);
    s.position.set(sx * 10, 0.6, -11);
    s.target.position.set(0, 19, -27);
    group.add(s, s.target);
    floods.push(s);
  }

  /* ---- trees ---- */
  const TB = new GeoBatch();
  const treeSpots = [];
  // Reuse the glow mask as soft tree shade in one call for the entire campus.
  const shade = new GeoBatch();
  const shadePlane = new THREE.PlaneGeometry(1, 1);
  for (const { x, z } of lampPos) {
    shade.add('shade', shadePlane, { x, y: 0.055, z, sx: 1.7, sy: 1.3, rx: -Math.PI / 2 });
    shade.add('shade', shadePlane, { x: x - 1.16, y: 0.054, z: z - 1.52, sx: 0.46, sy: 6,
      rx: -Math.PI / 2, rz: 0.65 });
  }
  const canopyShade = (x, z, y, size) => {
    for (const scale of [0.28, 1]) {
      shade.add('shade', shadePlane, { x: x - scale * 1.8, y: y + 0.056, z: z - scale,
        rx: -Math.PI / 2, sx: size * scale, sy: size * scale * 0.83 });
    }
  };
  const addPalm = (x, z) => {
    canopyShade(x, z, 0, 9);
    const g = palmGeometries(rand), ry = rand() * Math.PI * 2;
    TB.add('palmTrunk', g.trunk, { x, z, ry });
    g.fronds.forEach((f, i) => TB.add(i % 3 === 0 ? 'palmCrown' : 'palmLeaf', f, { x, z, ry }));
    treeSpots.push({ x, z });
    colliders.push({ type: 'circle', x, z, r: 0.45 });
  };
  const addNeem = (x, z, s = 1, y = 0) => {
    canopyShade(x, z, y, 13 * s);
    const g = neemGeometries(rand), ry = rand() * Math.PI * 2;
    g.branches.forEach((branch) => TB.add('trunk', branch, { x, y, z, ry, sx: s, sy: s, sz: s }));
    g.leaves.forEach((leaf) => TB.add('neemLeaf', leaf, { x, y, z, ry, sx: s, sy: s, sz: s }));
    treeSpots.push({ x, z });
    colliders.push({ type: 'circle', x, z, r: 0.55 * s });
  };
  for (let z = 22; z <= 54; z += 6.5) if (Math.abs(z - 42) > 4) { const row = z === 35 ? 33.2 : z; addPalm(-4.6, row); addPalm(4.6, row); }
  for (const x of [-34, -26, -18, 18, 26, 34]) addPalm(x, -19.5);
  [[-9, 62], [9, 62], [-56, -27], [-76, -27], [48, -1], [-14, 59], [14, 59]].forEach(([x, z]) => addPalm(x, z));
  [[-14, -46, 0.6], [14, -36.5, 0.6], [66, -4.5, 0], [-70, 18, 0], [-80, -10, 0]].forEach(([x, z, y]) => addNeem(x, z, 1.05, y));
  // scattered neem trees on lawns / margins (rejection sampling)
  for (let gx = CX0 + 5; gx < CX1 - 4; gx += 9) {
    for (let gz = CZ0 + 5; gz < CZ1 - 4; gz += 9) {
      const x = gx + (rand() - 0.5) * 6, z = gz + (rand() - 0.5) * 6;
      if (rand() > 0.5) continue;
      if (inBuilding(x, z, 4.5) || nearPath(x, z, 3.1)) continue;
      if (Math.hypot(x, z - 14) < 14 || Math.hypot(x - FX, z - FZ) < 7.5 || (x > 50 && x < 88 && z > 30 && z < 70)) continue;
      if (x > -11 && x < 15 && z > 48) continue;
      if (graph.nodeList.some((n) => Math.hypot(n.x - x, n.z - z) < 6)) continue;
      if (treeSpots.some((t) => Math.hypot(t.x - x, t.z - z) < 6)) continue;
      addNeem(x, z, 0.85 + rand() * 0.4);
    }
  }
  const shadeMat = new THREE.MeshBasicMaterial({ map: T.glow, color: 0x152118, transparent: true, depthWrite: false });
  group.add(shade.build({ shade: shadeMat }, { noShadow: ['shade'], noReceive: ['shade'] }));
  group.add(TB.build(M, { name: 'Trees' }));

  /* ---- static props batch ---- */
  group.add(P.build(M, { name: 'Props' }));

  // fountain water + spray
  const water = new THREE.Mesh(new THREE.CircleGeometry(4.25, 32), M.water);
  water.rotation.x = -Math.PI / 2;
  water.position.set(FX, 0.5, FZ);
  group.add(water);
  const sprayRand = mulberry32(303);
  const droplets = Array.from({ length: 216 }, (_, i) => ({
    angle: (i % 12) * Math.PI / 6,
    phase: sprayRand(), speed: 0.62 + sprayRand() * 0.22, spread: 0.66 + sprayRand() * 0.46,
  }));
  const sprayGeometry = new THREE.BufferGeometry();
  const sprayPosition = new THREE.BufferAttribute(new Float32Array(droplets.length * 3), 3);
  sprayPosition.setUsage(THREE.DynamicDrawUsage);
  sprayGeometry.setAttribute('position', sprayPosition);
  const sprayMat = new THREE.PointsMaterial({ color: 0xe1f3ff, map: T.glow, size: 0.11, transparent: true, opacity: 0.8, depthWrite: false });
  const spray = new THREE.Points(sprayGeometry, sprayMat);
  spray.position.set(FX, 0.52, FZ);
  spray.frustumCulled = false;
  group.add(spray);
  const ripples = Array.from({ length: 3 }, () => {
    const ripple = new THREE.Mesh(
      new THREE.RingGeometry(0.98, 1, 32),
      new THREE.MeshBasicMaterial({ color: 0xc5e2ec, transparent: true, depthWrite: false }),
    );
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.set(FX, 0.512, FZ);
    group.add(ripple);
    return ripple;
  });

  /* ---- gate & road signage ---- */
  const signs = [];
  const sign = (lines, w, h, opts, pos, ry = 0) => {
    const tex = makeTextTexture(lines, opts);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.1, roughness: 0.6 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.rotation.y = ry;
    group.add(m);
    signs.push(m);
    return m;
  };
  const gateOpts = { width: 1024, height: 128, bg: '#651e29', fg: '#f7f0dc', border: '#e3c9a5', font: 'bold 50px Georgia, serif', subFont: 'bold 30px Georgia, serif' };
  sign('SMIU', 4.65, 0.94, { ...gateOpts, width: 512, font: 'bold 98px Georgia, serif' }, [0, 7.35, CZ1 + 0.65]);
  sign('SMIU', 4.65, 0.94, { ...gateOpts, width: 512, font: 'bold 98px Georgia, serif' }, [0, 7.35, CZ1 - 0.65], Math.PI);
  const roadOpts = { width: 512, height: 96, bg: '#14532d', fg: '#ffffff', border: '#ffffff', font: 'bold 40px "Segoe UI", Arial, sans-serif' };
  sign('AIWAN-E-TIJARAT ROAD', 5.2, 1.0, roadOpts, [-16, 2.8, 73.4]);
  sign('I.I. CHUNDRIGAR RD', 5.2, 1.0, { ...roadOpts, arrow: 'right' }, [16, 2.8, 73.4]);
  const postMat = M.darkMetal;
  for (const x of [-16, 16]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), postMat);
    p.position.set(x, 1.2, 73.3);
    group.add(p);
  }
  sign('STAFF GATE', 3.6, 0.8, roadOpts, [CX1 + 0.85, 4.8, 44], Math.PI / 2);

  // directional fingerposts at key junctions
  const targets = {
    'IT TOWER': [-66, -52], 'MAIN BUILDING': [0, -40], 'TALPUR HOUSE': [62, -27], 'LIBRARY': [-54, 33],
    'AUDITORIUM': [-70, 50], 'CAFETERIA': [-56, 0], 'MAIN GATE': [0, 72], 'PARKING': [69, 50],
  };
  const posts = {
    GATE_PLAZA: ['MAIN BUILDING', 'AUDITORIUM', 'PARKING'],
    CENTRAL_PLAZA: ['IT TOWER', 'TALPUR HOUSE', 'LIBRARY', 'MAIN GATE'],
    NW_JUNCTION: ['IT TOWER', 'CAFETERIA', 'MAIN BUILDING'],
    NE_JUNCTION: ['TALPUR HOUSE', 'MAIN BUILDING', 'PARKING'],
    AVENUE_S: ['LIBRARY', 'AUDITORIUM', 'MAIN GATE'],
  };
  const texCache = new Map();
  const fingerTex = (label, dir) => {
    const k = label + dir;
    if (!texCache.has(k)) texCache.set(k, makeTextTexture(label, { width: 384, height: 72, bg: '#651e29', fg: '#fff7e0', border: '#e3c9a5', font: 'bold 34px "Segoe UI", Arial, sans-serif', arrow: dir }));
    return texCache.get(k);
  };
  for (const [nodeId, labels] of Object.entries(posts)) {
    const n = graph.node(nodeId);
    const px = n.x + (nodeId === 'GATE_PLAZA' ? 5.8 : 3), pz = n.z + 3;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.6, 8), postMat);
    post.position.set(px, 1.8, pz);
    post.castShadow = true;
    group.add(post);
    colliders.push({ type: 'circle', x: px, z: pz, r: 0.25 });
    labels.forEach((label, i) => {
      const [tx, tz] = targets[label];
      const ang = Math.atan2(-(tz - pz), tx - px);      // board long axis points at the target
      const board = new THREE.Group();
      board.position.set(px, 3.2 - i * 0.48, pz);
      board.rotation.y = ang;
      for (const [side, dir] of [[1, 'right'], [-1, 'left']]) {
        const mat = new THREE.MeshStandardMaterial({ map: fingerTex(label, dir), roughness: 0.6, emissive: 0xffffff, emissiveMap: fingerTex(label, dir), emissiveIntensity: 0.1 });
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), mat);
        pl.position.set(1.0, 0, side * 0.026);
        if (side < 0) pl.rotation.y = Math.PI;
        board.add(pl);
        signs.push(pl);
      }
      group.add(board);
    });
  }

  /* ---- traffic on the road & parked cars ---- */
  const carColors = ['#c0392b', '#ecf0f1', '#2c3e50', '#2980b9', '#7f8c8d', '#f1c40f', '#16a085'];
  const carMats = carColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.6 }));
  const glassCar = new THREE.MeshStandardMaterial({ color: 0x1b2631, roughness: 0.1, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3c4, emissiveIntensity: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2a2a, emissiveIntensity: 0.2 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.92 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0x9ca1a4, roughness: 0.4, metalness: 0.58 });
  const profile = (coordinates, width, bevel) => {
    const outline = new THREE.Shape();
    outline.moveTo(...coordinates[0]);
    coordinates.slice(1).forEach(([x, y]) => outline.lineTo(x, y));
    outline.closePath();
    const geometry = new THREE.ExtrudeGeometry(outline, {
      depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1,
    });
    geometry.translate(0, 0, -width / 2);
    return geometry;
  };
  const bodyGeo = profile([[-2.05, 0.37], [-2.08, 0.72], [-1.83, 0.94], [0.45, 1.04],
    [1.82, 0.87], [2.02, 0.73], [2.05, 0.46], [1.83, 0.38]], 1.64, 0.078);
  const cabinGeo = profile([[-1.5, 0.92], [-0.92, 1.48], [0.23, 1.51], [1.12, 0.96]], 1.42, 0.05);
  const details = new GeoBatch();
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.23, 18);
  const hubGeo = new THREE.CylinderGeometry(0.227, 0.227, 0.025, 14);
  for (const side of [-1, 1]) {
    for (const axle of [-1.28, 1.28]) {
      details.add('tire', tireGeo, { x: axle, y: 0.35, z: side * 0.82, rx: Math.PI / 2 });
      details.add('hub', hubGeo, { x: axle, y: 0.35, z: side * 0.93, rx: Math.PI / 2 });
    }
    details.box('head', 0.05, 0.12, 0.39, 2.095, 0.66, side * 0.57);
    details.box('tail', 0.05, 0.13, 0.35, -2.12, 0.67, side * 0.57);
    details.box('tire', 0.17, 0.12, 0.25, 0.64, 1.08, side * 0.83);
    details.box('hub', 0.06, 0.48, 0.015, -0.3, 0.97, side * 0.766);
  }
  details.box('tire', 0.09, 0.13, 0.72, 2.11, 0.49, 0);
  details.box('hub', 0.045, 0.1, 0.29, -2.15, 0.47, 0);
  const equipment = details.build({ tire: tireMat, hub: hubMat, head: headMat, tail: tailMat },
    { name: 'Vehicle fittings', noShadow: ['head', 'tail', 'hub'] });
  const makeCar = (mat) => {
    const c = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, mat);
    const cab = new THREE.Mesh(cabinGeo, glassCar);
    body.castShadow = cab.castShadow = true;
    c.add(body, cab, equipment.clone(true));
    return c;
  };
  const traffic = [];
  for (let i = 0; i < 10; i++) {
    const car = makeCar(carMats[i % carMats.length]);
    const east = i % 2 === 0;
    car.position.set(-275 + Math.floor(i / 2) * 125 + (east ? 32 : 0) + rand() * 25, 0, east ? 80.5 : 87.5);
    car.rotation.y = east ? 0 : Math.PI;
    traffic.push({ car, v: east ? 11.8 : -10.8 });
    group.add(car);
  }
  for (let i = 0; i < 12; i++) {
    if (rand() < 0.25) continue;
    const car = makeCar(carMats[Math.floor(rand() * carMats.length)]);
    const row = i < 6 ? 0 : 1, k = i % 6;
    car.position.set(55.7 + k * 3.4, 0, row ? 59 : 41);
    car.rotation.y = Math.PI / 2 + (row ? Math.PI : 0);
    group.add(car);
    colliders.push({ type: 'box', x0: car.position.x - 1.1, x1: car.position.x + 1.1, z0: car.position.z - 2.3, z1: car.position.z + 2.3 });
  }

  /* ---- city backdrop (I.I. Chundrigar Road business district feel) ---- */
  const C = new GeoBatch();
  const keys = ['city', 'city2', 'city3'];
  for (let gx = -330; gx <= 330; gx += 34) {
    for (let gz = -330; gz <= 330; gz += 34) {
      const x = gx + (rand() - 0.5) * 10, z = gz + (rand() - 0.5) * 10;
      if (x > CX0 - 34 && x < CX1 + 34 && z > CZ0 - 34 && z < CZ1 + 34) continue;
      if (z > 66 && z < 108) continue;
      const r = Math.hypot(x, z);
      if (r > 340 || rand() < 0.18) continue;
      const w = 16 + rand() * 16, d = 16 + rand() * 16;
      const tall = (x > 60 && z > 110) || (x < -150 && z > 60) ? 1.9 : 1;   // taller towers towards the business district
      const near = THREE.MathUtils.clamp((r - 120) / 160, 0.28, 1);         // keep the skyline low next to the campus
      const h = (12 + rand() * 38) * tall * near;
      C.add(keys[Math.floor(rand() * 3)], worldBox(w, h, d, 12.8), { x, y: h / 2, z, ry: (rand() - 0.5) * 0.1 });
    }
  }
  group.add(C.build(M, { name: 'City', noShadow: ['city', 'city2', 'city3'] }));

  /* ---- crowds for dynamic events ---- */
  const crowd = new CrowdSystem(group, rand);
  const blocked = (x, z) => inBuilding(x, z, 0.8) || colliders.some((c) => (c.type === 'circle' ? Math.hypot(c.x - x, c.z - z) < c.r + 0.5 : false))
    || graph.nodeList.some((n) => Math.hypot(n.x - x, n.z - z) < 1.6);
  for (const ev of Object.values(EVENTS)) if (ev.crowd) crowd.add(ev.id, ev.zones, ev.crowd.count, ev.crowd.kind, blocked);

  /* ---- runtime API ---- */
  return {
    colliders, crowd, signs,
    applyLighting(state) {
      const n = state.night, g = state.golden;
      M.bulb.emissiveIntensity = 0.14 + n * 3.4 + g * 0.42;
      glowMat.opacity = Math.min(0.8, n * 0.74 + g * 0.12);
      poolMat.opacity = n * 0.5 + g * 0.08;
      shadeMat.opacity = (state.high ? 0.21 : 0.56) * (1 - n * 0.7);
      pointLights.forEach((l) => { l.visible = state.high; l.intensity = n * 22 + g * 3; });
      floods.forEach((s) => { s.visible = state.high; s.intensity = n * 650; });
      for (const k of keys) M[k].emissiveIntensity = n * 1.1 + g * 0.18;
      headMat.emissiveIntensity = 0.2 + n * 2.5;
      tailMat.emissiveIntensity = 0.2 + n * 1.5;
      for (const s of signs) s.material.emissiveIntensity = 0.08 + n * 0.85;
    },
    setWetness(w) {
      for (const m of wetMats) {
        m.roughness = m.userData.base.roughness * (1 - 0.62 * w);
        m.color.copy(m.userData.base.color).multiplyScalar(1 - 0.22 * w);
      }
    },
    update(dt, elapsed) {
      for (const t of traffic) {
        t.car.position.x += t.v * dt;
        if (t.car.position.x > 330) t.car.position.x = -330;
        if (t.car.position.x < -330) t.car.position.x = 330;
      }
      for (const [i, drop] of droplets.entries()) {
        const t = (elapsed * drop.speed + drop.phase) % 1;
        const distance = (0.14 + 3.45 * t) * drop.spread;
        const height = Math.max(0, 1.65 + t * (3.4 - 5.05 * t));
        sprayPosition.setXYZ(i, Math.cos(drop.angle) * distance, height, Math.sin(drop.angle) * distance);
      }
      sprayPosition.needsUpdate = true;
      for (const [i, ripple] of ripples.entries()) {
        const phase = (elapsed * 0.62 + i / ripples.length) % 1;
        ripple.scale.setScalar(0.65 + phase * 3.55);
        ripple.material.opacity = Math.sin(Math.PI * phase) * 0.22;
      }
      T.water.offset.set(Math.sin(elapsed * 0.2) * 0.05, elapsed * 0.02);
      crowd.update(dt, elapsed);
    },
  };
}
