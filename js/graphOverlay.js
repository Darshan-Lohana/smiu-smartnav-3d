/**
 * graphOverlay.js — 3D visualisation of the state-space graph and the search.
 *  • Node beacons (instanced spheres) + glow halos visible through walls
 *  • Edge tubes merged into ONE mesh with per-vertex RGBA colours (cheap updates)
 *  • Colour-coded search state: S0 cyan · SG magenta/gold · frontier amber ·
 *    explored crimson · current white · final path neon emerald (+ moving pulses)
 *  • CSS2D labels with live g(n), h(n), f(n)
 *  • Ghost paths for algorithm comparison
 */
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { BUILDINGS, stairTreadCount } from './campusData.js';

export const STATE_COLORS = {
  idle: '#9fb4d0', start: '#00e5ff', goal: '#ff3df2', frontier: '#ffb300',
  explored: '#ff2d55', current: '#ffffff', path: '#6bef38', replaced: '#6b7280',
};
const NODE_Y = 1.5;      // beacon height above the walkable floor
const EDGE_Y = 0.28;     // tube height above the floor
const ROUTE_Y = 0.14;    // ribbon height above each tread or walking surface

function ribbonGeometry(points) {
  const widths = [-0.52, -0.29, 0.29, 0.52];
  const positions = [], colors = [], indices = [];
  const sides = [];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x, dz = points[i].z - points[i - 1].z;
    sides.push(Math.hypot(dx, dz) > 1e-6 ? new THREE.Vector2(dz, -dx).normalize() : null);
  }
  let lastSide = sides.find(Boolean) || new THREE.Vector2(1, 0);
  for (let i = 0; i < points.length; i++) {
    const prev = sides[i - 1] || lastSide, next = sides[i] || prev;
    const side = prev.clone().add(next);
    if (side.lengthSq() < 0.001) side.copy(next);
    const miter = Math.max(0.55, side.normalize().dot(next));
    const p = points[i];
    widths.forEach((w, k) => {
      positions.push(p.x + side.x * w / miter, p.y, p.z + side.y * w / miter);
      colors.push(1, 1, 1, k === 0 || k === 3 ? 0 : 1);
      if (i > 0 && k > 0) {
        const current = i * widths.length + k;
        const previous = current - widths.length;
        indices.push(previous - 1, previous, current - 1, previous, current, current - 1);
      }
    });
    lastSide = next;
  }
  // White direction chevrons share the route mesh. Skip stairs and lifts.
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], side = sides[i - 1];
    const length = a.distanceTo(b);
    if (!side || length < 1.1 || Math.abs(b.y - a.y) > 0.45) continue;
    const count = Math.ceil(length / 2.65);
    for (let j = 0; j < count; j++) {
      const p = a.clone().lerp(b, (j + 0.5) / count);
      const start = positions.length / 3;
      for (const [x, z] of [[-0.38,-0.23],[0,0.09],[0.38,-0.23],[-0.38,0.01],[0,0.33],[0.38,0.01]]) {
        positions.push(p.x + side.x*x - side.y*z, p.y + 0.024 + z*(b.y-a.y)/length, p.z + side.y*x + side.x*z);
        colors.push(4, 1, 8, 1);
      }
      for (const index of [0,1,3,3,1,4,1,2,4,4,2,5]) indices.push(start + index);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

const HALO_VERT = /* glsl */`
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 0.0, 256.0);
  gl_Position = projectionMatrix * mv;
  vColor = aColor; vAlpha = aAlpha;
}`;
const HALO_FRAG = /* glsl */`
uniform sampler2D uMap;
varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha);
}`;

const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1) : '∞');

export class GraphOverlay {
  constructor(scene, graph, textures) {
    this.graph = graph;
    this.textures = textures;
    this.group = new THREE.Group();
    this.group.name = 'GraphOverlay';
    scene.add(this.group);
    this.ids = graph.nodeList.map((n) => n.id);
    this.index = new Map(this.ids.map((id, i) => [id, i]));
    this.state = new Map(this.ids.map((id) => [id, 'idle']));
    this.info = new Map();      // state id -> {g, h, f}
    this.start = null;
    this.goal = null;
    this.hover = null;
    this.labelMode = 'smart';
    this.visible = true;
    this.pathData = null;
    this._buildNodes();
    this._buildEdges();
    this._buildMarkers();
    this.ghostGroup = new THREE.Group();
    this.group.add(this.ghostGroup);
    this.refreshEdgeHeat();
    this._paintNodes();
  }

  /* ------------------------------------------------------------------ build */
  _buildNodes() {
    const N = this.ids.length;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.spheres = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 18, 12), mat, N);
    this.spheres.frustumCulled = false;
    this.spheres.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.group.add(this.spheres);
    // invisible larger spheres for picking
    this.hit = new THREE.InstancedMesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial(), N);
    this.hit.visible = false;
    this.hit.userData.overlayPick = true;
    this.group.add(this.hit);
    // halos (one Points draw call, visible through walls)
    const pos = new Float32Array(N * 3);
    this.ids.forEach((id, i) => {
      const n = this.graph.node(id);
      pos.set([n.x, n.y + NODE_Y, n.z], i * 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.haloMat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending, uniforms: { uMap: { value: this.textures.glow }, uScale: { value: 800 } },
    });
    this.halos = new THREE.Points(g, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 990;
    this.group.add(this.halos);
    // stems (floor -> beacon)
    const sp = new Float32Array(N * 6);
    this.ids.forEach((id, i) => {
      const n = this.graph.node(id);
      sp.set([n.x, n.y + 0.05, n.z, n.x, n.y + NODE_Y - 0.4, n.z], i * 6);
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    this.stems = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 }));
    this.group.add(this.stems);
    const m = new THREE.Matrix4();
    this.ids.forEach((id, i) => {
      const n = this.graph.node(id);
      m.makeTranslation(n.x, n.y + NODE_Y, n.z);
      this.hit.setMatrixAt(i, m);
    });
    // CSS2D labels
    this.labels = new Map();
    for (const id of this.ids) {
      const n = this.graph.node(id);
      const el = document.createElement('div');
      el.className = `node-label kind-${n.kind}${n.key ? ' key' : ''}`;
      el.innerHTML = `<span class="nl-name"></span><span class="nl-metrics"></span>`;
      el.querySelector('.nl-name').textContent = n.short;
      const obj = new CSS2DObject(el);
      obj.position.set(n.x, n.y + NODE_Y + 1.0, n.z);
      obj.center.set(0.5, 1);
      this.group.add(obj);
      this.labels.set(id, { obj, el, metrics: el.querySelector('.nl-metrics') });
    }
  }

  _buildEdges() {
    const geos = [];
    this.edgeRanges = new Map();
    let offset = 0;
    for (const e of this.graph.edges) {
      const pts = [];
      for (const p of this.graph.edgePolyline(e)) {
        const point = new THREE.Vector3(p.x, p.y + EDGE_Y, p.z);
        if (!pts.length || pts[pts.length - 1].distanceToSquared(point) > 1e-8) pts.push(point);
      }
      if (pts.length < 2) { this.edgeRanges.set(e.id, [offset, 0]); continue; }
      const path = new THREE.CurvePath();
      for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      const g = new THREE.TubeGeometry(path, Math.max(2, (pts.length - 1) * 2), 0.075, 6, false).toNonIndexed();
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      const count = g.attributes.position.count;
      this.edgeRanges.set(e.id, [offset, count]);
      offset += count;
      geos.push(g);
    }
    const pos = new Float32Array(offset * 3);
    let o = 0;
    for (const g of geos) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; g.dispose(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.edgeColors = new THREE.BufferAttribute(new Float32Array(offset * 4), 4);
    geo.setAttribute('color', this.edgeColors);
    this.edges = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.edges.frustumCulled = false;
    this.edges.renderOrder = 5;
    this.edgesGhost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false }));
    this.edgesGhost.frustumCulled = false;
    this.edgesGhost.renderOrder = 980;
    this.group.add(this.edges, this.edgesGhost);
    this.edgeBase = new Map();
  }

  _buildMarkers() {
    const ring = (color) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.55, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      return m;
    };
    const beam = (color, h) => {
      const g = new THREE.CylinderGeometry(0.32, 0.32, h, 16, 1, true);
      g.translate(0, h / 2, 0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      return m;
    };
    this.startRing = ring(STATE_COLORS.start);
    this.goalRing = ring(STATE_COLORS.goal);
    this.startBeam = beam(STATE_COLORS.start, 14);
    this.goalBeam = beam(STATE_COLORS.goal, 40);
    this.group.add(this.startRing, this.goalRing, this.startBeam, this.goalBeam);
    // Glowing route ribbon with softened shoulders and moving light pulses.
    const ribbon = { vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false };
    this.pathMat = new THREE.MeshBasicMaterial({ ...ribbon, color: STATE_COLORS.path, toneMapped: false, opacity: 0.9 });
    this.pathGhostMat = new THREE.MeshBasicMaterial({ ...ribbon, color: STATE_COLORS.path, opacity: 0.21, depthTest: false });
    this.pathMesh = null;
    const P = 14;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    this.pulses = new THREE.Points(pg, new THREE.PointsMaterial({
      map: this.textures.glow, color: 0xcaff93, size: 1.3, transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.pulses.visible = false;
    this.pulses.frustumCulled = false;
    this.pulses.renderOrder = 995;
    this.group.add(this.pulses);
  }

  /* ------------------------------------------------------------- picking */
  get pickables() { return [this.hit]; }
  nodeIdFromHit(hit) { return hit && hit.object === this.hit ? this.ids[hit.instanceId] : null; }

  /* ------------------------------------------------------------ settings */
  setVisible(v) {
    this.visible = v;
    if (this.pathGhost) this.pathGhost.visible = v;
    this._placeMarkers();
    for (const o of [this.spheres, this.halos, this.stems, this.edges, this.edgesGhost]) o.visible = v;
    this._updateLabels();
  }
  setLabelMode(mode) { this.labelMode = mode; this._updateLabels(); }
  setStartGoal(start, goal) { this.start = start; this.goal = goal; this._placeMarkers(); this._paintNodes(); }
  setHover(id) { if (id !== this.hover) { this.hover = id; this._paintNodes(); } }
  resize(height, fovDeg) { this.haloMat.uniforms.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)); }

  _placeMarkers() {
    const place = (ring, beam, id) => {
      const n = id && this.graph.node(id);
      ring.visible = !!n && (this.visible || id === this.goal);
      beam.visible = !!n && this.visible;
      if (!n) return;
      ring.position.set(n.x, n.y + 0.07, n.z);
      beam.position.set(n.x, n.y, n.z);
    };
    place(this.startRing, this.startBeam, this.start);
    place(this.goalRing, this.goalBeam, this.goal);
  }

  /* ------------------------------------------------------------- search */
  resetSearch() {
    for (const id of this.ids) this.state.set(id, 'idle');
    this.info.clear();
    this.treeEdges = new Map();
    this.clearPath();
    this.refreshEdgeHeat();
    this._paintNodes();
  }

  /** Apply a step snapshot from a search generator. */
  applyStep(step) {
    for (const id of this.ids) this.state.set(id, 'idle');
    this.info.clear();
    const treeEdges = new Map();
    for (const n of step.tree.values()) {
      if (n.status === 'replaced') { if (n.edgeId !== null && !treeEdges.has(n.edgeId)) treeEdges.set(n.edgeId, 'replaced'); continue; }
      const prev = this.info.get(n.state);
      if (!prev || n.g < prev.g) this.info.set(n.state, { g: n.g, h: n.h, f: n.g + n.h });
      if (n.edgeId !== null) treeEdges.set(n.edgeId, n.status === 'frontier' ? 'frontier' : 'explored');
    }
    for (const s of step.explored) this.state.set(s, 'explored');
    for (const f of step.frontier) if (this.state.get(f.state) !== 'explored') this.state.set(f.state, 'frontier');
    if (step.current) this.state.set(step.current.state, step.type === 'goal' ? 'path' : 'current');
    if (step.path) for (const s of step.path) this.state.set(s, 'path');
    this.treeEdges = treeEdges;
    this.refreshEdgeHeat();
    this._paintNodes();
    if (step.path) this.showPath(step.path);
  }

  /** Colour idle edges by their current cost multiplier (events / accessibility). */
  refreshEdgeHeat() {
    const c = new THREE.Color();
    const cool = new THREE.Color('#5b84c4'), warm = new THREE.Color('#ff8a3d'), hot = new THREE.Color('#ff2d2d');
    const tree = this.treeEdges || new Map();
    const pathEdges = this.pathData ? this.pathData.edgeIds : new Set();
    for (const e of this.graph.edges) {
      const br = this.graph.costBreakdown(e, e.a, e.b);
      let alpha = 0.5;
      if (!Number.isFinite(br.total)) { c.set('#3a3f47'); alpha = 0.35; }
      else {
        const mult = br.event;
        if (mult <= 1.01) c.copy(cool);
        else if (mult < 2.5) c.copy(cool).lerp(warm, Math.min(1, (mult - 1) / 1.5));
        else c.copy(warm).lerp(hot, Math.min(1, (mult - 2.5) / 2));
        if (mult > 1.01) alpha = 0.8;
      }
      const t = tree.get(e.id);
      if (t === 'frontier') { c.set(STATE_COLORS.frontier); alpha = 0.95; }
      else if (t === 'explored') { c.set(STATE_COLORS.explored); alpha = 0.9; }
      else if (t === 'replaced') { c.set(STATE_COLORS.replaced); alpha = 0.6; }
      if (pathEdges.has(e.id)) { alpha = 0.15; }
      this._setEdgeColor(e.id, c, alpha);
    }
    this.edgeColors.needsUpdate = true;
  }

  _setEdgeColor(edgeId, color, alpha) {
    const [start, count] = this.edgeRanges.get(edgeId);
    const arr = this.edgeColors.array;
    for (let i = start; i < start + count; i++) {
      arr[i * 4] = color.r; arr[i * 4 + 1] = color.g; arr[i * 4 + 2] = color.b; arr[i * 4 + 3] = alpha;
    }
  }

  _paintNodes() {
    const c = new THREE.Color();
    const m = new THREE.Matrix4();
    const hc = this.halos.geometry.attributes.aColor, hs = this.halos.geometry.attributes.aSize, ha = this.halos.geometry.attributes.aAlpha;
    const stemC = this.stems.geometry.attributes.color;
    this.ids.forEach((id, i) => {
      const n = this.graph.node(id);
      let st = this.state.get(id);
      if (id === this.start && st !== 'path' && st !== 'current') st = 'start';
      if (id === this.goal && st !== 'current') st = 'goal';
      const base = STATE_COLORS[st];
      c.set(base);
      const boost = st === 'idle' ? 0.9 : st === 'explored' ? 1.25 : 1.6;
      const scale = { idle: n.key ? 0.8 : 0.55, start: 1.35, goal: 1.45, frontier: 1.0, explored: 0.9, current: 1.5, path: 1.1, replaced: 0.7 }[st] * (id === this.hover ? 1.5 : 1);
      this.spheres.setColorAt(i, c.clone().multiplyScalar(boost));
      m.makeScale(scale, scale, scale).setPosition(n.x, n.y + NODE_Y, n.z);
      this.spheres.setMatrixAt(i, m);
      hc.setXYZ(i, c.r, c.g, c.b);
      hs.setX(i, { idle: n.key ? 2.4 : 1.4, start: 6, goal: 7, frontier: 3.8, explored: 3.0, current: 7.5, path: 4.2, replaced: 1.5 }[st] * (id === this.hover ? 1.4 : 1));
      ha.setX(i, { idle: 0.35, start: 0.95, goal: 1, frontier: 0.85, explored: 0.7, current: 1, path: 0.9, replaced: 0.3 }[st]);
      stemC.setXYZ(i * 2, c.r, c.g, c.b);
      stemC.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    });
    this.spheres.instanceMatrix.needsUpdate = true;
    this.spheres.instanceColor.needsUpdate = true;
    hc.needsUpdate = hs.needsUpdate = ha.needsUpdate = stemC.needsUpdate = true;
    this._updateLabels();
  }

  _updateLabels() {
    for (const [id, L] of this.labels) {
      const n = this.graph.node(id);
      const st = this.state.get(id);
      const inf = this.info.get(id);
      const special = id === this.start || id === this.goal || id === this.hover;
      let show = this.visible && this.labelMode !== 'off' && (this.labelMode === 'all' || n.key || !!inf || special);
      L.obj.visible = show;
      L.el.dataset.state = id === this.start ? 'start' : id === this.goal ? 'goal' : st;
      L.el.classList.toggle('has-metrics', !!inf);
      L.metrics.textContent = inf ? `g ${fmt(inf.g)} · h ${fmt(inf.h)} · f ${fmt(inf.f)}` : '';
    }
  }

  /* --------------------------------------------------------------- paths */
  _polyline(path) {
    const pts = [];
    const append = ({ x, y, z }) => {
      const point = new THREE.Vector3(x, y + ROUTE_Y, z);
      if (!pts.length || pts[pts.length - 1].distanceToSquared(point) > 1e-8) pts.push(point);
    };
    for (let i = 1; i < path.length; i++) {
      const e = this.graph.findEdge(path[i - 1], path[i]);
      const seg = this.graph.edgePolyline(e, path[i - 1]);
      if (e.type !== 'stairs') { seg.forEach(append); continue; }
      const floorHeight = BUILDINGS[this.graph.node(e.a).building].floorH;
      for (let k = 1; k < seg.length; k++) {
        const start = seg[k - 1], end = seg[k];
        const count = stairTreadCount(start, end, floorHeight);
        if (!count) { append(start); append(end); continue; }
        const rising = end.y > start.y;
        const low = rising ? start : end, high = rising ? end : start;
        const steps = [low];
        const point = (t, y) => ({ x: THREE.MathUtils.lerp(low.x, high.x, t), y, z: THREE.MathUtils.lerp(low.z, high.z, t) });
        for (let j = 0; j < count; j++) {
          const y = THREE.MathUtils.lerp(low.y, high.y, (j + 1) / count);
          steps.push(point(j / count, y), point((j + 1) / count, y));
        }
        (rising ? steps : steps.reverse()).forEach(append);
      }
    }
    return pts;
  }

  showPath(path) {
    this.clearPath(false);
    if (!path || path.length < 2) return;
    const pts = this._polyline(path);
    if (pts.length < 2) return;
    const geo = ribbonGeometry(pts);
    this.pathMesh = new THREE.Mesh(geo, this.pathMat);
    this.pathGhost = new THREE.Mesh(geo, this.pathGhostMat);
    this.pathGhost.renderOrder = 985;
    this.pathGhost.visible = this.visible;
    this.group.add(this.pathMesh, this.pathGhost);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const edgeIds = new Set();
    for (let i = 1; i < path.length; i++) edgeIds.add(this.graph.findEdge(path[i - 1], path[i]).id);
    this.pathData = { pts, cum, total: cum[cum.length - 1], edgeIds };
    this.pulses.visible = true;
    this.refreshEdgeHeat();
  }

  clearPath(refresh = true) {
    if (this.pathMesh) {
      this.group.remove(this.pathMesh, this.pathGhost);
      this.pathMesh.geometry.dispose();
      this.pathMesh = this.pathGhost = null;
    }
    this.pathData = null;
    this.pulses.visible = false;
    if (refresh) this.refreshEdgeHeat();
  }

  /** Thin coloured tubes for comparing several algorithms' paths. */
  setGhostPaths(list) {
    for (const ch of [...this.ghostGroup.children]) { this.ghostGroup.remove(ch); ch.geometry.dispose(); ch.material.dispose(); }
    list.forEach(({ path, color }, i) => {
      if (!path || path.length < 2) return;
      const pts = this._polyline(path).map((p) => p.clone().add(new THREE.Vector3(0, 0.35 + i * 0.22, 0)));
      if (pts.length < 2) return;
      const curve = new THREE.CurvePath();
      for (let k = 1; k < pts.length; k++) curve.add(new THREE.LineCurve3(pts[k - 1], pts[k]));
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(500, pts.length * 5), 0.09, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }));
      mesh.renderOrder = 970;
      this.ghostGroup.add(mesh);
    });
  }

  _pointAt(d, out) {
    const { pts, cum } = this.pathData;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid; }
    const t = (d - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    return out.copy(pts[lo]).lerp(pts[hi], t);
  }

  /* -------------------------------------------------------------- update */
  update(dt, elapsed, camera) {
    const pulse = 1 + Math.sin(elapsed * 4) * 0.12;
    for (const [ring, beam] of [[this.startRing, this.startBeam], [this.goalRing, this.goalBeam]]) {
      if (!ring.visible) continue;
      ring.scale.setScalar(pulse);
      ring.rotation.z += dt * 0.8;
      beam.material.opacity = 0.2 + 0.1 * Math.sin(elapsed * 3);
    }
    if (this.pathData && this.pulses.visible) {
      const pa = this.pulses.geometry.attributes.position;
      const n = pa.count, total = this.pathData.total, v = new THREE.Vector3();
      const spacing = Math.max(6, total / n);
      for (let i = 0; i < n; i++) {
        const d = (elapsed * 14 + i * spacing) % Math.max(total, 1e-3);
        this._pointAt(d, v);
        pa.setXYZ(i, v.x, v.y + 0.05, v.z);
      }
      pa.needsUpdate = true;
    }
    // distance-based label culling keeps third-person views readable
    if (camera && this.labelMode !== 'off') {
      for (const [id, L] of this.labels) {
        if (!L.obj.visible) continue;
        const d = camera.position.distanceTo(L.obj.position);
        const far = id === this.start || id === this.goal ? 1e9 : this.graph.node(id).key ? 320 : 150;
        L.el.classList.toggle('culled', d > far);
      }
    }
  }
}
