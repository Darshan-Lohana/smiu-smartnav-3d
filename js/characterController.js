/**
 * characterController.js
 *  • StudentAvatar      — articulated low-poly student with procedural idle / walk / run
 *  • CharacterController — waypoint steering along the search path (stairs, elevator),
 *                          manual WASD / arrow-key walking with bounding-volume collision
 *  • CameraRig          — Third-person spring-arm, Drone (OrbitControls) and First-person
 *                          POV cameras with smooth eased transitions between them
 */
import * as THREE from 'three';
import { BUILDINGS, stairTreadCount } from './campusData.js';
import { StudentAvatar } from './studentAvatar.js';
export { StudentAvatar } from './studentAvatar.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const UP = new THREE.Vector3(0, 1, 0);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const REACH_RADIUS = 0.45;
const PROGRESS_TIMEOUT = 3.5;
const MAX_STEP_CHANGE = 0.52;
const MOVE_EPSILON = 1e-6;

function slideVector(dx, dz, normal) {
  const into = Math.min(0, dx * normal.x + dz * normal.z);
  return [dx - normal.x * into, dz - normal.z * into];
}

function routePoint(p, edge, graph, previous, node = null, index = null) {
  const type = edge?.type ?? 'path';
  const treads = type === 'stairs'
    ? stairTreadCount(previous, p, BUILDINGS[graph.node(edge.a).building].floorH)
    : 0;
  return { p: new THREE.Vector3(p.x, p.y, p.z), edge, type, treads, node, idx: index };
}

/* ========================================================================= */
/* Character controller                                                       */
/* ========================================================================= */
export class CharacterController {
  constructor(scene, graph, campus) {
    this.graph = graph;
    this.campus = campus;
    this.avatar = new StudentAvatar();
    this.object = this.avatar.root;
    scene.add(this.object);
    this.position = this.object.position;
    this.yaw = Math.PI;                    // facing north (-z)
    this.quat = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    this.walkSpeed = 3.4;
    this.running = false;
    this.timeScale = 1;
    this.route = null;
    this.liftLanding = null;
    this.queuedPath = null;
    this.manual = { f: 0, r: 0, run: false };
    this.callbacks = {};
    this.speedNow = 0;
    this.onElevator = false;
    this.radius = 0.35;

  }

  get headPosition() { return this.position.clone().add(new THREE.Vector3(0, 1.62, 0)); }
  get forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  get isWalking() { return !!this.route; }
  get isIndoor() { return this._insideFootprint(this.position.x, this.position.z); }

  teleportToNode(id) {
    const n = this.graph.node(id);
    this.route = null;
    this.liftLanding = null;
    this.queuedPath = null;
    this.onElevator = false;
    this.position.set(n.x, n.y, n.z);
    this.currentNode = id;
    if (n.kind === 'elevator' && this.campus.elevator) this.campus.elevator.car.position.y = n.y;
    const connection = this.graph.neighbors(id).find(({ edge }) => edge.type !== 'elevator');
    const forward = connection && this.graph.edgePolyline(connection.edge, id)
      .find((point) => Math.hypot(point.x - n.x, point.z - n.z) > 0.15);
    if (forward) {
      this.yaw = Math.atan2(forward.x - n.x, forward.z - n.z);
      this.quat.setFromAxisAngle(UP, this.yaw);
      this.object.quaternion.copy(this.quat);
    }
  }

  /** Nearest graph node to the avatar (used as S0 when "start from my position"). */
  nearestNode() {
    const p = this.position;
    const segment = this.route?.pts[this.route.seg];
    const landing = this.liftLanding?.stop ?? (segment?.type === 'elevator' ? segment.node : null);
    const edge = segment?.edge ?? this._walkableSurface(p.x, p.z)?.edge;
    // The closest point across a wall may be unrelated to the lane underfoot.
    const lane = edge && [this.graph.node(edge.a), this.graph.node(edge.b)];
    const node = landing ? this.graph.node(landing)
      : this.graph.nearestNode(p.x, p.y, p.z, (candidate) => !lane || lane.includes(candidate));
    if (node.kind === 'elevator' && this.graph.activeEvents.has('elevatorOutage')) {
      const exit = this.graph.adj.get(node.id).find(({ edge }) => edge.type === 'elevator_door');
      if (exit) return exit.to;
    }
    return node.id;
  }

  /** Preserve the current corridor when starting a new route mid-walk. */
  _approachTo(id) {
    const p = this.position;
    let approach = null;
    for (const { edge } of this.graph.adj.get(id) || []) {
      const points = this.graph.edgePolyline(edge, id);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const ab = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
        const offset = new THREE.Vector3(p.x - a.x, p.y - a.y, p.z - a.z);
        const t = THREE.MathUtils.clamp(offset.dot(ab) / Math.max(ab.lengthSq(), MOVE_EPSILON), 0, 1);
        const point = ab.multiplyScalar(t).add(new THREE.Vector3(a.x, a.y, a.z));
        const distance = point.distanceTo(p);
        if (distance > 2 || approach && approach.distance <= distance) continue;
        approach = { edge, point, distance, tail: points.slice(0, i).reverse() };
      }
    }
    return approach;
  }

  /** Follow the same doorway and landing geometry in either direction. */
  followPath(path, callbacks = {}) {
    if (!path.length) return;
    if (this.liftLanding) {
      this.queuedPath = { path, callbacks };
      return;
    }
    this.callbacks = callbacks;
    const first = this.graph.node(path[0]);
    const start = new THREE.Vector3(first.x, first.y, first.z);
    const pts = [routePoint(this.position, null, this.graph)];
    if (this.position.distanceTo(start) > MOVE_EPSILON) {
      const approach = this._approachTo(first.id);
      if (approach) {
        const { edge, point, tail } = approach;
        if (approach.distance > MOVE_EPSILON) pts.push(routePoint(point, null, this.graph));
        for (const p of tail.slice(0, -1)) pts.push(routePoint(p, edge, this.graph, pts[pts.length - 1].p));
        pts.push(routePoint(first, edge, this.graph, pts[pts.length - 1].p, first.id, 0));
      } else {
        pts.push(routePoint(first, null, this.graph, pts[0].p, first.id, 0));
      }
    }
    for (let i = 1; i < path.length; i++) {
      const edge = this.graph.findEdge(path[i - 1], path[i]);
      const points = this.graph.edgePolyline(edge, path[i - 1]);
      for (let k = 1; k < points.length; k++) {
        const arrival = k === points.length - 1;
        pts.push(routePoint(points[k], edge, this.graph, points[k - 1], arrival ? path[i] : null, arrival ? i : null));
      }
    }
    // Check complete segments, including a return from manual exploration.
    if (this.campus.world && !this.campus.world.checkRoute(pts)) {
      this.stop();
      return;
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].p.distanceTo(pts[i - 1].p));
    this.route = { pts, cum, s: 0, seg: 1, path, total: cum[cum.length - 1], stalled: 0 };
    if (this.route.total < MOVE_EPSILON) this._arrive();
  }

  stop() {
    const segment = this.route?.pts[this.route.seg];
    if (this.onElevator && segment?.type === 'elevator' && segment.node) {
      this.liftLanding = { stop: segment.node, y: segment.p.y };
    }
    this.queuedPath = null;
    this.route = null;
    this.onElevator = Boolean(this.liftLanding);
  }

  _finishLiftLanding(dt) {
    const landing = this.liftLanding;
    const dy = landing.y - this.position.y;
    this.position.y += Math.sign(dy) * Math.min(Math.abs(dy), 2.6 * dt);
    const car = this.campus.elevator?.car;
    if (car) car.position.y = this.position.y;
    if (Math.abs(landing.y - this.position.y) > MOVE_EPSILON) return;
    this.currentNode = landing.stop;
    this.onElevator = false;
    this.liftLanding = null;
    if (this.queuedPath) {
      const { path, callbacks } = this.queuedPath;
      this.queuedPath = null;
      this.followPath(path, callbacks);
    }
  }

  _arrive() {
    const cb = this.callbacks.onArrive;
    const last = this.route?.path?.[this.route.path.length - 1];
    this.route = null;
    this.onElevator = false;
    if (last) this.currentNode = last;
    if (cb) cb(last);
  }

  setManualInput(f, r, run) { this.manual = { f, r, run }; }

  /* ---------------------------------------------------------- collisions */
  _insideFootprint(x, z) {
    return Object.values(BUILDINGS).some(({ footprint }) =>
      x > footprint.x0 && x < footprint.x1 && z > footprint.z0 && z < footprint.z1);
  }

  _walkableSurface(x, z, allowOutside = false) {
    let best = null;
    let distance = Infinity;
    for (const edge of this.graph.edges) {
      if (edge.type === 'elevator') continue;
      const a = this.graph.node(edge.a), b = this.graph.node(edge.b);
      if (this.graph.isDisabled(edge)) {
        const cabin = b.kind === 'elevator' ? b : a;
        // An outage blocks boarding but never blocks an occupant from exiting.
        const lobby = cabin === b ? a : b;
        const towardLobby = (z - this.position.z) * (lobby.z - cabin.z) >= 0;
        const beforeLobby = (this.position.z - lobby.z) * (lobby.z - cabin.z) < 0;
        const exitingLift = edge.type === 'elevator_door' && towardLobby && beforeLobby
          && Math.hypot(cabin.x - this.position.x, cabin.y - this.position.y) < 1.1;
        if (!exitingLift) continue;
      }
      if (!a.building && !b.building && !edge.doorApproach) continue;
      const points = this.graph.edgePolyline(edge);
      for (let i = 1; i < points.length; i++) {
        const from = points[i - 1], to = points[i];
        const dx = to.x - from.x, dz = to.z - from.z;
        const lengthSquared = dx * dx + dz * dz;
        if (!lengthSquared) continue;
        const t = THREE.MathUtils.clamp(((x - from.x) * dx + (z - from.z) * dz) / lengthSquared, 0, 1);
        const cx = from.x + dx * t, cz = from.z + dz * t;
        const lateral = Math.hypot(x - cx, z - cz);
        const width = edge.doorway ? 1.1 - this.radius : edge.type === 'stairs' ? (a.building === 'IT' ? 0.35 : 0.6) : a.building && b.building ? 1.65 : 0.9;
        if (!allowOutside && lateral > width) continue;
        const count = edge.type === 'stairs' ? stairTreadCount(from, to, BUILDINGS[a.building].floorH) : 0;
        const y = this._walkHeight(from, to, t, count);
        const heightChange = Math.abs(y - this.position.y);
        if (heightChange > MAX_STEP_CHANGE || lateral + heightChange >= distance) continue;
        best = { x, y, z, cx, cz, stairs: Boolean(count), edge };
        distance = lateral + heightChange;
      }
    }
    return best;
  }

  _walkHeight(from, to, t, treadCount) {
    if (!treadCount) return THREE.MathUtils.lerp(from.y, to.y, t);
    const ascending = to.y > from.y;
    const progress = ascending ? t : 1 - t;
    const level = Math.min(treadCount, Math.floor(progress * treadCount) + 1);
    return Math.min(from.y, to.y) + Math.abs(to.y - from.y) * (progress === 0 ? 0 : level / treadCount);
  }

  _collisionNormal(colliders, x, y, z) {
    for (const obstacle of colliders) {
      if (obstacle.y0 !== undefined && (obstacle.y0 > y + 1.55 || obstacle.y1 <= y + 0.08)) continue;
      if (obstacle.type === 'circle') {
        const dx = x - obstacle.x, dz = z - obstacle.z;
        const distance = Math.hypot(dx, dz);
        if (distance < obstacle.r + this.radius) {
          const depth = obstacle.r + this.radius - distance;
          if (distance > MOVE_EPSILON) return { x: dx / distance, z: dz / distance, depth, obstacle };
          return { x: 1, z: 0, depth, obstacle };
        }
      } else if (obstacle.type === 'box') {
        const left = obstacle.x0 - this.radius;
        const right = obstacle.x1 + this.radius;
        const north = obstacle.z0 - this.radius;
        const south = obstacle.z1 + this.radius;
        if (x <= left || x >= right || z <= north || z >= south) continue;
        const sides = [
          { distance: x - left, x: -1, z: 0 },
          { distance: right - x, x: 1, z: 0 },
          { distance: z - north, x: 0, z: -1 },
          { distance: south - z, x: 0, z: 1 },
        ];
        const side = sides.reduce((nearest, candidate) => candidate.distance < nearest.distance ? candidate : nearest);
        return { x: side.x, z: side.z, depth: side.distance, obstacle };
      }
    }
    return null;
  }

  _manualSurface(x, z) {
    const path = this._walkableSurface(x, z);
    if (path) {
      if (path.edge.type === 'elevator_door' && this.campus.elevator) {
        this.campus.elevator.car.position.y = path.y;
      }
      const normal = this._collisionNormal(this.campus.world?.near(x, z) || this.campus.interiorColliders || [], x, path.y, z);
      return { ...path, normal };
    }
    if (!this._insideFootprint(x, z) && this.position.y <= MAX_STEP_CHANGE) {
      const normal = this._collisionNormal(this.campus.world?.near(x, z) || this.campus.colliders, x, 0, z);
      return { x, y: 0, z, stairs: false, normal };
    }
    // Walk freely on the modelled floors. Keep stair voids and shafts closed.
    const world = this.campus.world;
    const floor = world?.floor(x, this.position.y, z);
    if (floor != null) {
      return { x, y: floor, z, stairs: false, normal: this._collisionNormal(world.near(x, z), x, floor, z) };
    }
    const near = this._walkableSurface(x, z, true);
    if (!near) return null;
    const dx = near.cx - x, dz = near.cz - z;
    const distance = Math.hypot(dx, dz);
    return distance > MOVE_EPSILON ? { normal: { x: dx / distance, z: dz / distance } } : null;
  }

  _manualStep(dx, dz) {
    const pos = this.position;
    let surface = this._manualSurface(pos.x + dx, pos.z + dz);
    if (surface?.normal?.obstacle) {
      this.campus.world?.contact(surface.normal.obstacle);
      const origin = this._manualSurface(pos.x, pos.z);
      const escapedDepth = origin?.normal?.obstacle === surface.normal.obstacle
        && surface.normal.depth + MOVE_EPSILON < origin.normal.depth;
      if (escapedDepth) surface.normal = null;
    }
    if (surface?.normal) {
      const [sx, sz] = slideVector(dx, dz, surface.normal);
      surface = this._manualSurface(pos.x + sx, pos.z + sz);
    }
    if (!surface || surface.normal) return 0;
    const moved = Math.hypot(surface.x - pos.x, surface.z - pos.z);
    pos.set(surface.x, surface.y, surface.z);
    return surface.stairs ? -moved : moved;
  }

  /* -------------------------------------------------------------- update */
  update(dt, cameraYaw) {
    const sdt = dt * this.timeScale;
    let speed = 0, climbing = 0, running = this.running;
    if (this.liftLanding) {
      this._finishLiftLanding(sdt);
    } else if (this.route) {
      ({ speed, climbing, running } = this._advanceRoute(dt, sdt));
    } else if (this.manual.f || this.manual.r) {
      running = this.manual.run;
      const v = this.walkSpeed * (running ? 1.9 : 1);
      const fwd = new THREE.Vector3(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const dir = fwd.multiplyScalar(this.manual.f).add(right.multiplyScalar(this.manual.r)).normalize();
      // Substeps keep collision checks stable at higher walk speeds.
      const distance = v * sdt;
      const substeps = Math.max(1, Math.ceil(distance / 0.16));
      let total = 0;
      for (let i = 0; i < substeps; i++) {
        const moved = this._manualStep(dir.x * distance / substeps, dir.z * distance / substeps);
        total += Math.abs(moved);
        if (moved < 0) climbing = 1;
      }
      speed = total / Math.max(MOVE_EPSILON, sdt);
      this._turnTo(Math.atan2(dir.x, dir.z), sdt, 10);
    }
    this.speedNow = speed;
    this.object.quaternion.copy(this.quat);
    this.avatar.animate(sdt, speed, { running, climbing });
  }

  _advanceRoute(dt, sdt) {
    const route = this.route;
    const end = route.pts[route.seg];
    const startDistance = route.cum[route.seg - 1];
    const endDistance = route.cum[route.seg];
    const endLength = endDistance - startDistance;
    const elevator = end.type === 'elevator';
    const stairs = end.type === 'stairs';
    const running = this.running && !stairs && !elevator;
    const car = this.campus.elevator?.car;
    const boarding = end.type === 'elevator_door' && end.node && this.graph.node(end.node).kind === 'elevator';

    if (boarding && car && Math.abs(car.position.y - end.p.y) > 0.06) {
      const before = car.position.y;
      this._moveElevator(route, end.type, sdt);
      route.stalled = Math.abs(car.position.y - before) > MOVE_EPSILON ? 0 : route.stalled + dt;
      if (route.stalled >= PROGRESS_TIMEOUT) car.position.y = end.p.y;
      return { speed: 0, climbing: 0, running: false };
    }

    const requestedSpeed = elevator ? 2.6 : this.walkSpeed * (stairs ? 0.55 : running ? 1.9 : 1);
    const before = route.s;
    const ordinaryStep = Math.max(0, requestedSpeed * sdt);
    route.stalled = ordinaryStep > MOVE_EPSILON ? 0 : route.stalled + dt;
    // The watchdog advances only along this segment. Long healthy segments can
    // run past 3.5 seconds without forcing a shortcut across their endpoint.
    const recoveryStep = route.stalled >= PROGRESS_TIMEOUT ? Math.max(0, 8 * dt) : 0;
    const step = Math.max(ordinaryStep, recoveryStep);
    route.s = Math.min(endDistance, before + step);
    const remaining = endDistance - route.s;
    const close = remaining <= REACH_RADIUS;
    if (close && remaining <= step * 0.2 + MOVE_EPSILON) route.s = endDistance;
    const progress = endLength > MOVE_EPSILON ? (route.s - startDistance) / endLength : 1;
    const a = route.pts[route.seg - 1].p;
    this.position.lerpVectors(a, end.p, progress);
    this.position.y = this._walkHeight(a, end.p, progress, end.treads);
    this.onElevator = elevator;
    this._moveElevator(route, end.type, sdt);
    if (!elevator) {
      const look = this._pointAt(Math.min(route.total, route.s + 1.6));
      const dx = look.x - this.position.x, dz = look.z - this.position.z;
      if (dx * dx + dz * dz > 0.01) this._turnTo(Math.atan2(dx, dz), sdt || dt, 7);
    }

    if (route.s >= endDistance) {
      if (end.node) this.currentNode = end.node;
      if (end.idx !== null) this.callbacks.onNode?.(end.node, end.idx);
      if (this.route === route) {
        if (route.seg === route.pts.length - 1) this._arrive();
        else {
          route.seg++;
          route.stalled = 0;
        }
      }
    }
    const speed = elevator ? 0 : (route.s - before) / Math.max(sdt || dt, MOVE_EPSILON);
    return { speed, climbing: end.treads ? 1 : 0, running };
  }

  _pointAt(d) {
    const R = this.route;
    let i = 1;
    while (i < R.cum.length - 1 && R.cum[i] < d) i++;
    const t = (d - R.cum[i - 1]) / Math.max(1e-6, R.cum[i] - R.cum[i - 1]);
    return R.pts[i - 1].p.clone().lerp(R.pts[i].p, THREE.MathUtils.clamp(t, 0, 1));
  }

  _turnTo(targetYaw, dt, rate) {
    const target = new THREE.Quaternion().setFromAxisAngle(UP, targetYaw);
    this.quat.slerp(target, damp(rate, dt));           // spherical interpolation of heading
    const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    this.yaw = e.y;
  }

  _moveElevator(R, type, dt) {
    const el = this.campus.elevator;
    if (!el) return;
    const next = R.pts[R.seg];
    let targetY = null;
    if (type === 'elevator') targetY = this.position.y;
    else if (type === 'elevator_door' && next.node && this.graph.node(next.node).kind === 'elevator') targetY = next.p.y;
    if (targetY === null) return;
    if (type === 'elevator') el.car.position.y = targetY;
    else el.car.position.y += (targetY - el.car.position.y) * damp(3, dt);
  }
}

/* ========================================================================= */
/* Camera rig                                                                 */
/* ========================================================================= */
export class CameraRig {
  constructor(camera, dom, character) {
    this.camera = camera;
    this.dom = dom;
    this.char = character;
    this.mode = 'drone';
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 420;
    this.controls.target.set(0, 0, -7);
    camera.position.set(-12, 115, 148);
    this.controls.update();
    this.followAvatar = true;
    this.followYaw = character.yaw;
    this.orbitPitch = 0.145;
    this.distance = 3.85;
    this.lookYaw = character.yaw;
    this.lookPitch = 0;
    this.pullback = 0;
    this.indoorWeight = 0;
    this.transition = null;
    this._drag = null;
    this.idleTimer = 0;
    this._occlusionRay = new THREE.Ray();
    this._occlusionHit = new THREE.Vector3();
    dom.addEventListener('pointerdown', (e) => {
      if (this.mode === 'drone' || e.button !== 0 || !e.isPrimary) return;
      this._drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      dom.setPointerCapture(e.pointerId);
    });
    const endDrag = (e) => {
      if (e.pointerId === this._drag?.id) this._drag = null;
    };
    dom.addEventListener('pointerup', endDrag);
    dom.addEventListener('pointercancel', endDrag);
    dom.addEventListener('lostpointercapture', endDrag);
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._drag?.id || this.mode === 'drone') return;
      const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
      this._drag.x = e.clientX;
      this._drag.y = e.clientY;
      this.idleTimer = 0;
      if (this.mode === 'third') {
        this.followYaw -= dx * 0.005;
        this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.004, -0.08, 1.0);
      } else {
        this.lookYaw -= dx * 0.004;
        this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.004, -1.2, 1.2);
      }
    });
    dom.addEventListener('wheel', (e) => {
      if (this.mode === 'third') this.distance = THREE.MathUtils.clamp(this.distance * (1 + Math.sign(e.deltaY) * 0.12), 2.9, 12);
    }, { passive: true });
  }

  /** Yaw used for camera-relative WASD movement. */
  get yaw() {
    if (this.mode === 'third') return this.followYaw;
    if (this.mode === 'first') return this.lookYaw;
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    return Math.atan2(d.x, d.z);
  }

  setMode(mode) {
    if (mode === this.mode && !this.transition) return;
    this.transition = {
      fromPos: this.camera.position.clone(), fromQuat: this.camera.quaternion.clone(), t: 0, dur: 1.3,
    };
    if (this.mode === 'drone') this._lastDrone = { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    const heading = this.mode === 'drone' ? this.char.yaw : this.yaw;
    this.mode = mode;
    this._drag = null;
    this.controls.enabled = false;
    this.char.object.visible = mode !== 'first';
    if (mode === 'third') {
      this.followYaw = this.char.yaw;
      this.orbitPitch = 0.145;
      this.indoorWeight = Number(this.char.isIndoor);
    }
    if (mode === 'first') {
      this.lookYaw = heading;
      this.lookPitch = 0;
    }
  }

  /** Fly the drone camera to frame a point. */
  focusOn(target, dist = 120) {
    if (this.mode !== 'drone') return;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.transition = { fromPos: this.camera.position.clone(), fromQuat: this.camera.quaternion.clone(), t: 0, dur: 1.1,
      dronePose: { pos: target.clone().add(dir.multiplyScalar(dist)), target: target.clone() } };
    this.controls.enabled = false;
  }

  _clipBoom(eye, camera) {
    if (this.char.campus.world) {
      this.char.campus.world.clipCamera(eye, camera);
      return;
    }
    const ray = this._occlusionRay;
    ray.origin.copy(eye);
    const length = ray.direction.subVectors(camera, eye).length();
    if (length <= 0.45) return;
    ray.direction.multiplyScalar(1 / length);
    let safeLength = length;
    for (const record of this.char.campus.buildings?.values() ?? []) {
      const box = record.box;
      // The current room remains readable through its cutaway walls and roof.
      if (eye.x >= box.min.x - 0.4 && eye.x <= box.max.x + 0.4
        && eye.z >= box.min.z - 0.4 && eye.z <= box.max.z + 0.4) continue;
      const hit = ray.intersectBox(box, this._occlusionHit);
      if (hit) safeLength = Math.min(safeLength, eye.distanceTo(hit) - 0.28);
    }
    if (safeLength < length) ray.at(Math.max(0.48, safeLength), camera);
  }

  _desired() {
    const c = this.char;
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    if (this.mode === 'third') {
      const indoor = this.indoorWeight;
      const fwd = new THREE.Vector3(Math.sin(this.followYaw), 0, Math.cos(this.followYaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const arm = this.distance + this.pullback;
      const back = THREE.MathUtils.lerp(Math.cos(this.orbitPitch) * arm, 2.55 + this.pullback * 0.12, indoor);
      const height = THREE.MathUtils.lerp(1.36 + Math.sin(this.orbitPitch) * arm, 2.23, indoor);
      const anchor = c.position.clone();
      anchor.y += 1.46;
      pos.copy(c.position).addScaledVector(fwd, -back).addScaledVector(right, 0.47 - indoor * 0.22);
      pos.y += height;
      look.copy(anchor).addScaledVector(fwd, 2.55 - indoor * 1.35);
      look.addScaledVector(right, 0.24 - indoor * 0.16);
      look.y += 0.58 - indoor * 0.65;
      this._clipBoom(anchor, pos);
      pos.y = Math.max(0.55, pos.y);
    } else if (this.mode === 'first') {
      const yaw = this.lookYaw;
      pos.copy(c.position);
      pos.y += 1.65;
      look.copy(pos).add(new THREE.Vector3(Math.sin(yaw) * Math.cos(this.lookPitch), Math.sin(this.lookPitch), Math.cos(yaw) * Math.cos(this.lookPitch)));
    } else {
      const p = this.transition?.dronePose || this._lastDrone || { pos: new THREE.Vector3(-12, 115, 148), target: new THREE.Vector3(0, 0, -7) };
      pos.copy(p.pos);
      look.copy(p.target);
    }
    return { pos, look };
  }

  update(dt) {
    const c = this.char;
    this.pullback += (Math.min(1.45, c.speedNow * 0.19) - this.pullback) * damp(3.3, dt);
    this.indoorWeight += (Number(c.isIndoor) - this.indoorWeight) * damp(3.5, dt);
    this.idleTimer += dt;
    if (c.isWalking && !this._drag && this.idleTimer > 0.65) {
      const viewYaw = this.yaw;
      const turn = Math.atan2(Math.sin(c.yaw - viewYaw), Math.cos(c.yaw - viewYaw));
      if (this.mode === 'third') this.followYaw += turn * damp(3.9, dt);
      if (this.mode === 'first') {
        this.lookYaw += turn * damp(2.8, dt);
        this.lookPitch *= 1 - damp(1.2, dt);
      }
    }
    const targetFov = this.mode === 'drone' ? 55 : this.mode === 'first' ? 65
      : THREE.MathUtils.lerp(47, 59, this.indoorWeight) + this.pullback * 1.35;
    if (Math.abs(this.camera.fov - targetFov) > 0.03) {
      this.camera.fov += (targetFov - this.camera.fov) * damp(5, dt);
      this.camera.updateProjectionMatrix();
    }
    if (this.transition) {
      const T = this.transition;
      T.t = Math.min(1, T.t + dt / T.dur);
      const k = T.t < 0.5 ? 4 * T.t ** 3 : 1 - (-2 * T.t + 2) ** 3 / 2;
      const { pos, look } = this._desired();
      const m = new THREE.Matrix4().lookAt(pos, look, UP);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      this.camera.position.lerpVectors(T.fromPos, pos, k);
      this.camera.quaternion.slerpQuaternions(T.fromQuat, q, k);
      if (T.t >= 1) {
        this.transition = null;
        if (this.mode === 'drone') {
          this.controls.target.copy(look);
          this.controls.enabled = true;
          this.controls.update();
        }
      }
      return;
    }
    if (this.mode === 'drone') {
      if (this.followAvatar && c.isWalking) {
        const goal = c.position.clone();
        const delta = goal.sub(this.controls.target).multiplyScalar(damp(2, dt));
        this.controls.target.add(delta);
        this.camera.position.add(delta);
      }
      this.controls.update();
      return;
    }
    const { pos, look } = this._desired();
    if (this.mode === 'third') {
      this.camera.position.lerp(pos, damp(7, dt));
      this._clipBoom(c.headPosition, this.camera.position);
      this.camera.position.y = Math.max(0.55, this.camera.position.y);
    } else {
      // Keep the eye attached across tight doorways while easing stair bob.
      this.camera.position.x = pos.x;
      this.camera.position.z = pos.z;
      this.camera.position.y += (pos.y - this.camera.position.y) * damp(24, dt);
    }
    const rotation = new THREE.Matrix4().lookAt(this.camera.position, look, UP);
    const aim = new THREE.Quaternion().setFromRotationMatrix(rotation);
    this.camera.quaternion.slerp(aim, damp(this.mode === 'third' ? 9 : 17, dt));
  }
}
