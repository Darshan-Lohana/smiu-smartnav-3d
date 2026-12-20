/**
 * main.js — application bootstrap & orchestration.
 *   scene loop · search playback (generator stepping) · raycast picking (click any
 *   node / building to set S0 / SG) · search-tree sync · event re-weighting & live
 *   re-planning · assistant intents · benchmark · cameras · keyboard shortcuts.
 */
import * as THREE from 'three';
import { installWalkthrough } from './campusDetails.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CampusGraph, BUILDINGS, EVENTS, floorName } from './campusData.js';
import { SearchProblem, ALGORITHMS, ALGORITHM_ORDER, runSearch, benchmarkSearch } from './searchAlgorithms.js';
import { createTextures } from './textures.js';
import { Environment } from './environment.js';
import { buildCampus } from './campusBuilder.js';
import { GraphOverlay } from './graphOverlay.js';
import { CharacterController, CameraRig } from './characterController.js';
import { SearchTreeView } from './searchTreeView.js';
import { SmartAssistant } from './assistant.js';
import { UI } from './ui.js';
import { mountNavigator } from './navigatorVue.js';

window.__SMIU_LOADING = true;
const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const params = new URLSearchParams(location.search);
if (params.has('test')) {      // headless test mode: surface runtime errors in the title
  window.__errors = [];
  addEventListener('error', (e) => { window.__errors.push(e.message); document.title = `ERR ${e.message}`; });
  addEventListener('unhandledrejection', (e) => { window.__errors.push(String(e.reason)); document.title = `ERR ${e.reason}`; });
}
const SPEEDS = [1, 2, 4, 6, 10, 15, 25, 40, Infinity];
const CAMERA_MODES = ['third', 'drone', 'first'];
const LIGHTING_MODES = ['day', 'golden', 'night'];

async function progress(pct, text) {
  $('loaderBar').style.width = `${pct}%`;
  $('loaderText').textContent = text;
  await nextFrame();
}

class App {
  async init() {
    this.graph = new CampusGraph();
    this.scene = new THREE.Scene();
    this._drawMap();
    await progress(10, 'Checking graphics support…');
    const canvas = document.createElement('canvas');
    if (!params.has('map')) {
      try {
        const context = canvas.getContext('webgl2', { antialias: true }) || canvas.getContext('webgl2');
        if (context) await this._init3D(canvas, context);
      } catch (error) {
        console.warn('Using the 2D campus map.', error);
        this.renderer?.dispose();
        this.renderer = null;
      }
    }
    if (!this.renderer) this._initMap();
    $('tgMap').addEventListener('click', () => this._openView(!!this.renderer));

    await progress(88, 'Preparing navigation…');
    this.cleanView = false;

    this.ui = new UI(this.graph);
    this.tree = new SearchTreeView($('treeCanvas'), $('treeTip'), this.graph);
    this.assistant = new SmartAssistant(this.graph);
    this.state = { start: 'GATE', goal: 'IT_201', algo: 'astar', speed: 3, events: new Set(), avoidStairs: false, autoWalk: true, voice: false, labelsOn: true, xray: false };
    this.runner = null;
    this.lastResult = null;
    this.pendingChat = null;
    this.manualStartDirty = false;
    this.mouse = { x: 0, y: 0, moved: false, down: null };
    this.raycaster = new THREE.Raycaster();
    this.cutawayRay = new THREE.Ray();
    this.cutawayHead = new THREE.Vector3();
    this.cutawayHit = new THREE.Vector3();

    this.view = mountNavigator(this, SPEEDS);
    this._bindUI();
    if (this.renderer) this._bindPointer();
    this._bindKeys();
    this.ui.populateSelects();
    this.ui.renderEvents(this.state.events, (id) => this.toggleEvent(id));
    this.ui.algoInfo('astar');
    this.setStart('GATE', true);
    this.setGoal('IT_201');
    this._setupCompactLayout();
    if (this.renderer) {
      const lighting = params.get('tod');
      this.env.setTimeOfDay(LIGHTING_MODES.includes(lighting) ? lighting : 'day', true);
      this.campus.applyLighting(this.env.state);
      this._onResize();
      addEventListener('resize', () => this._onResize());
    }

    await progress(100, 'Ready');
    $('loader').classList.add('done');
    if (params.has('test')) $('loader').style.display = 'none';
    else setTimeout(() => { $('loader').style.display = 'none'; }, 800);
    window.__SMIU_READY = true;
    this.clock = new THREE.Clock();
    let nextFrameTime = 0;
    const tick = (now) => {
      // Limit Lite to 30 fps. The clock still measures real time between updates.
      if (!this.composer && now < nextFrameTime - 1) return;
      nextFrameTime = now + 1000 / 30;
      this._frame();
    };
    if (this.renderer) this.renderer.setAnimationLoop(tick);
    else setInterval(() => this._frame(), 1000 / 30);
    this._autotest();
  }

  /* ================================================================ setup */
  async _init3D(canvas, context) {
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    canvas.addEventListener('webglcontextlost', () => this._openView(true), { once: true });
    renderer.debug.onShaderError = () => this._openView(true);
    this.composer = null;
    renderer.localClippingEnabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    $('viewport').appendChild(renderer.domElement);
    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', top: '0', left: '0', pointerEvents: 'none' });
    $('viewport').appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.12, 2000);

    await progress(25, 'Painting procedural textures (sandstone, brick, terracotta)…');
    this.textures = createTextures(Math.min(4, renderer.capabilities.getMaxAnisotropy()));
    await progress(40, 'Raising the sky, sun and moon…');
    this.env = new Environment(renderer, this.scene);
    await progress(55, 'Building the Main Building, Talpur House, IT Tower, Auditorium…');
    this.campus = buildCampus(this.scene, this.graph, this.textures);
    this.env.onChange((s) => {
      this.campus.applyLighting(s);
      this.campus.setWetness(s.rain);
      if (this.bloom) this.bloom.threshold = 1 - 0.28 * s.night;
    });
    await progress(75, 'Laying out the state-space graph…');
    this.overlay = new GraphOverlay(this.scene, this.graph, this.textures);
    this.character = new CharacterController(this.scene, this.graph, this.campus);
    // One soft contact shadow anchors the student without a shadow map.
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.86),
      new THREE.MeshBasicMaterial({ map: this.textures.glow, color: 0x17130f, transparent: true, opacity: 0.62, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.045;
    this.character.object.add(shadow);
    this.rig = new CameraRig(this.camera, renderer.domElement, this.character);
    this.campus.world = installWalkthrough(this, BUILDINGS);
    this._buildingLabels();
    this.labelElements = this.labels.domElement;

  }

  _openView(map) {
    const url = new URL(location.href);
    if (map) url.searchParams.set('map', '1');
    else url.searchParams.delete('map');
    if (this.state) {
      for (const key of ['start', 'goal', 'algo']) url.searchParams.set(key, this.state[key]);
    }
    location.replace(url.href);
  }

  _initMap() {
    // Keep routing and movement independent of the graphics driver.
    this.rig = this.env = this.composer = this.camera = this.labels = this.textures = null;
    document.body.classList.add('map-mode');
    $('tgMap').textContent = 'Try 3D';
    $('tgMap').title = 'Retry 3D with WebGL 2';
    const viewport = $('viewport');
    viewport.replaceChildren($('campusMap'));
    $('mapStatus').hidden = false;
    $('mapStatus').textContent = params.has('map') ? '2D campus map' : 'WebGL unavailable · 2D campus map';
    this.scene = new THREE.Scene();
    this.campus = { colliders: [], labelObjects: [] };
    this.overlay = new GraphOverlay(this.scene, this.graph, { glow: null });
    this.character = new CharacterController(this.scene, this.graph, this.campus);
    this.bLabels = [];
    this.labelElements = $('mapNames');
    $('mapBuildings').addEventListener('click', event => {
      const goal = event.target.dataset.goal;
      if (this.graph.node(goal)) this.setGoal(goal);
    });
  }

  _drawMap() {
    const paths = this.graph.edges.filter(edge => {
      const a = this.graph.node(edge.a), b = this.graph.node(edge.b);
      return !a.building || !b.building;
    });
    $('mapWalks').innerHTML = paths.map(edge => {
      const points = this.graph.edgePolyline(edge).map(p => p.x + ',' + p.z);
      return `<polyline points="${points.join(' ')}"/>`;
    }).join('');
    $('mapBuildings').innerHTML = Object.values(BUILDINGS).map(({ footprint: f, entryNode }) =>
      `<rect data-goal="${entryNode}" x="${f.x0}" y="${f.z0}" width="${f.x1 - f.x0}" height="${f.z1 - f.z0}"/>`
    ).join('');
  }

  _buildingLabels() {
    const spots = { MB: [0, 37, -27, 'MAIN BUILDING · 1880s'], TH: [62, 17.5, -27, 'TALPUR HOUSE'], IT: [-66, 31, -52, 'IT TOWER'], AUX: [-68, 20, 46, 'AUDITORIUM & LIBRARY'], CAF: [-56, 8, 0, 'CAFETERIA'] };
    this.bLabels = [];
    for (const [id, [x, y, z, text]] of Object.entries(spots)) {
      const el = document.createElement('div');
      el.className = 'building-label';
      el.textContent = text;
      const o = new CSS2DObject(el);
      o.position.set(x, y, z);
      o.userData.id = id;
      this.scene.add(o);
      this.bLabels.push(o);
    }
  }

  _enableEffects() {
    const renderer = this.renderer;
    const gl = renderer.getContext();
    const hdr = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    const samples = renderer.capabilities.isWebGL2
      ? gl.getInternalformatParameter(gl.RENDERBUFFER, hdr ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES)
      : [];
    const frameTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: Math.max(0, ...(samples ?? []).filter((count) => count <= 4)),
    });
    frameTarget.texture.name = 'Campus HDR';
    this.composer = new EffectComposer(renderer, frameTarget);
    this.composer.setPixelRatio(1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.45, 1 - 0.28 * this.env.state.night);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  _toggleGraphics() {
    if (!this.renderer) return;
    const high = !this.composer;
    if (high) {
      this._enableEffects();
    } else {
      for (const pass of this.composer.passes) pass.dispose();
      this.composer.dispose();
      this.composer = this.bloom = null;
    }
    this.env.setHighQuality(high);
    document.body.classList.toggle('high-quality', high);
    const button = $('tgFx');
    button.textContent = high ? '✨ High' : '⚡ Lite';
    button.classList.toggle('active', high);
    button.setAttribute('aria-pressed', String(high));
    this._onResize();
  }

  _onResize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pixels = this.composer ? 3200000 : 691200;
    const ratio = Math.min(devicePixelRatio, this.composer ? 1.75 : 1, Math.sqrt(pixels / (w * h)));
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.labels.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(Math.floor(w * ratio), Math.floor(h * ratio));
      const scale = Math.min(1, 960 / Math.max(w, h));
      this.bloom.setSize(w * scale, h * scale);
    }
    this.overlay.resize(h * ratio, this.camera.fov);
  }

  /* ============================================================ selection */
  _updateStartSelection(id) {
    this.state.start = id;
    this.ui.ensureOption($('startSel'), id);
    $('startSel').value = id;
    this.overlay.setStartGoal(this.state.start, this.state.goal);
    this.manualStartDirty = false;
  }

  setStart(id, teleport = true) {
    this._updateStartSelection(id);
    if (teleport) {
      this.character.stop();
      this.character.teleportToNode(id);
    }
    this._invalidate();
  }

  setGoal(id) {
    this.state.goal = id;
    this.ui.ensureOption($('goalSel'), id);
    $('goalSel').value = id;
    this.overlay.setStartGoal(this.state.start, this.state.goal);
    this._invalidate();
  }

  setAlgo(key) {
    this.state.algo = key;
    this.view.selectedAlgorithm = key;
    this.ui.algoInfo(key);
    this._invalidate();
  }

  _invalidate() {
    this.runner = null;
    this.lastResult = null;
    this.pendingChat = null;
    this._pendingGhosts = null;
    this.view.route = { status: 'idle' };
    const goal = this.graph.node(this.state.goal);
    $('mapGoal').setAttribute('cx', goal.x);
    $('mapGoal').setAttribute('cy', goal.z);
    $('mapPath').removeAttribute('points');
    this.overlay.resetSearch();
    this.overlay.setGhostPaths([]);
    this.tree.reset();
    this.ui.telemetry('Idle', null);
    this.ui.formalism({ start: this.state.start, goal: this.state.goal, algoKey: this.state.algo, step: null });
    this.ui.frontierList(null);
  }

  /* =============================================================== search */
  problem() { return new SearchProblem(this.graph, this.state.start, this.state.goal); }

  startSearch({ instant = false, autoWalk = this.state.autoWalk, chat = null } = {}) {
    if (this.manualStartDirty || this.character.isWalking) {
      this._updateStartSelection(this.character.nearestNode());
    }
    this.character.stop();
    this._invalidate();
    const algo = this.state.algo;
    this.runner = { algo, gen: ALGORITHMS[algo].fn(this.problem()), playing: true, acc: 0, done: false, step: null, autoWalk, instant };
    this.pendingChat = chat;
    this.view.route = { status: 'searching' };
    this.ui.telemetry(`Running ${ALGORITHMS[algo].short}…`, null);
    if (instant) this._drain();
    else this.stepOnce();
  }

  stepOnce() {
    const R = this.runner;
    if (!R || R.done) return;
    const r = R.gen.next();
    if (r.done) { this._finish(r.value); return; }
    const step = r.value;
    R.step = step;
    this.overlay.applyStep(step);
    this.tree.update(step);
    this.ui.telemetry(step.type === 'goal' ? 'Goal reached' : `${ALGORITHMS[R.algo].short} · step ${step.step}`, step);
    this.ui.formalism({ start: this.state.start, goal: this.state.goal, algoKey: R.algo, step });
    this.ui.frontierList(step);
  }

  _drain() {
    const R = this.runner;
    while (R && !R.done && this.runner === R) this.stepOnce();
  }

  _finish(result) {
    const R = this.runner;
    R.done = true;
    R.playing = false;
    this.lastResult = result;
    const endpoints = { start: this.graph.node(result.start).name, goal: this.graph.node(result.goal).name };
    const prob = this.problem();
    const bench = benchmarkSearch(R.algo, prob);
    const optimal = runSearch('ucs', prob);
    this.ui.addBench([this._benchRow(R.algo, result, bench.avgMs, optimal.cost)]);
    if (!result.success) {
      this.view.route = { status: 'blocked', ...endpoints };
      this.ui.telemetry('No path', R.step);
      this.ui.chat('bot', `⛔ <b>${ALGORITHMS[R.algo].name}</b> exhausted the frontier — no route from ${this.graph.node(this.state.start).name} to ${this.graph.node(this.state.goal).name} under the current conditions.`);
      return;
    }
    const dir = this.assistant.buildDirections(result.path);
    const points = this.overlay.pathData?.pts || [];
    $('mapPath').setAttribute('points', points.map(p => p.x + ',' + p.z).join(' '));
    this.view.route = {
      status: 'ready', ...endpoints, steps: dir.steps.map(({ icon, text }) => ({ icon, text: text.replace(/<\/?b>/g, '') })),
      distance: Math.round(dir.distance),
      minutes: dir.minutes, stepFree: this.state.avoidStairs,
    };
    const A = ALGORITHMS[R.algo];
    const opt = Math.abs(result.cost - optimal.cost) < 1e-6;
    const summary = `🧭 <b>${A.name}</b>: ${this.graph.node(result.start).name} → <b>${this.graph.node(result.goal).name}</b><br>` +
      `Cost <b>${result.cost.toFixed(1)} m</b> · ${result.hops} moves · ≈ ${dir.minutes} min walk · expanded ${result.metrics.expanded} nodes · ` +
      `${opt ? '<span class="ok">optimal ✔</span>' : `<span class="bad">${((result.cost / optimal.cost - 1) * 100).toFixed(1)}% above optimal</span>`}`;
    this.ui.chat('bot', (this.pendingChat ? `${this.pendingChat}<br>` : '') + summary);
    if (this.state.voice) this.assistant.speak(`Route found using ${A.name}. About ${dir.minutes} minutes. ${dir.steps.slice(0, 3).map((s) => s.text).join(' ')}`);
    this.pendingChat = null;
    if (R.autoWalk) this.walk();
  }

  _benchRow(algo, res, ms, optimalCost) {
    const cond = [...this.state.events].map((e) => EVENTS[e].name).concat(this.state.avoidStairs ? ['avoid stairs'] : []).join(', ');
    return {
      algo, start: res.start, goal: res.goal, conditions: cond, success: res.success,
      expanded: res.metrics.expanded, generated: res.metrics.generated, maxFrontier: res.metrics.maxFrontier,
      cost: res.success ? res.cost : Infinity, hops: res.hops, ms, path: res.path,
      optimal: res.success && Math.abs(res.cost - optimalCost) < 1e-6, optimalCost,
    };
  }

  /** Run several algorithms headlessly, fill the benchmark and draw ghost paths. */
  compare(algos = ALGORITHM_ORDER, animateFirst = true) {
    const prob = this.problem();
    const optimal = runSearch('ucs', prob);
    const rows = algos.map((k) => { const b = benchmarkSearch(k, prob); return this._benchRow(k, b.result, b.avgMs, optimal.cost); });
    this.ui.addBench(rows);
    document.querySelector('[data-tab="tabBench"]').click();
    const table = rows.map((r) => `${ALGORITHMS[r.algo].short}: ${r.expanded} expanded, ${Number.isFinite(r.cost) ? r.cost.toFixed(1) : '∞'} m${r.optimal ? ' ✔' : ''}`).join('<br>');
    this.ui.chat('bot', `📊 Compared ${algos.map((k) => ALGORITHMS[k].short).join(' vs ')} to <b>${this.graph.node(this.state.goal).name}</b>:<br>${table}`);
    if (animateFirst) {
      this.setAlgo(algos[0]);
      this.startSearch({ autoWalk: false });
    }
    this._pendingGhosts = rows.filter((r) => r.success).map((r) => ({ path: r.path, color: ALGORITHMS[r.algo].color }));
  }

  walk() {
    if (!this.lastResult?.success) { this.ui.toast('Run a search first'); return; }
    if (this.character.isWalking) return;
    if (this.lastResult.start !== this.state.start || this.manualStartDirty) {
      if (!this.manualStartDirty && this.state.start === this.state.goal) {
        this.ui.toast('You are already at the destination');
        return;
      }
      this.startSearch({ instant: true, autoWalk: true });
      return;
    }
    const path = this.lastResult.path;
    this.ui.telemetry(`Walking → ${this.graph.node(path[path.length - 1]).short}`, this.runner?.step);
    this.character.followPath(path, {
      onNode: (id) => { $('tStatus').textContent = `Passing ${this.graph.node(id).short}`; },
      onArrive: (id) => {
        $('tStatus').textContent = `Arrived: ${this.graph.node(id).short}`;
        this.ui.toast(`🎯 Arrived at <b>${this.graph.node(id).name}</b>`);
        this._updateStartSelection(id);
      },
    });
  }

  /* =============================================================== events */
  toggleEvent(id, force) {
    const on = force ?? !this.state.events.has(id);
    if (on) this.state.events.add(id); else this.state.events.delete(id);
    this._applyConditions();
    if (id === 'rain') this.env?.setRain(on);
    if (EVENTS[id].crowd) this.campus.crowd?.setActive(id, on);
    this.ui.toast(`${EVENTS[id].icon} ${EVENTS[id].name}: <b>${on ? 'ON' : 'OFF'}</b>`);
    this._replan(`${EVENTS[id].icon} ${EVENTS[id].name} ${on ? 'started' : 'ended'} — edge costs changed.`);
  }

  _applyConditions() {
    this.graph.setConditions({ activeEvents: this.state.events, avoidStairs: this.state.avoidStairs });
    this.ui.renderEvents(this.state.events, (id) => this.toggleEvent(id));
    this.overlay.refreshEdgeHeat();
  }

  /** Live re-planning after edge weights change. */
  _replan(reason) {
    if (!this.runner && !this.lastResult) { this._invalidate(); return; }
    const old = this.lastResult;
    const oldCost = old?.success ? old.path.slice(1).reduce((c, s, i) => c + this.graph.edgeCost(this.graph.findEdge(old.path[i], s), old.path[i], s), 0) : null;
    if (this.character.isWalking) this.setStart(this.character.nearestNode(), false);
    const chat = `🔁 ${reason} ${oldCost === null ? '' : `Old route cost: ${Number.isFinite(oldCost) ? oldCost.toFixed(1) + ' m' : 'blocked'}. `}Re-planning with ${ALGORITHMS[this.state.algo].short}.`;
    this.overlay.setStartGoal(this.state.start, this.state.goal);
    this.startSearch({ chat, autoWalk: this.state.autoWalk });
  }

  /* ============================================================ assistant */
  async ask(text) {
    if (!text.trim()) return;
    this.ui.chat('user', text.replace(/</g, '&lt;'));
    const it = this.assistant.parse(text);
    const G = this.graph;
    switch (it.type) {
      case 'help': this.ui.chat('bot', this.assistant.helpText()); return;
      case 'time':
        if (!this.renderer) return this.ui.chat('bot', 'Lighting controls are available in the 3D view.');
        this.setTimeOfDay(it.mode); this.ui.chat('bot', `Switching to ${it.mode === 'golden' ? 'golden hour' : it.mode} lighting.`); return;
      case 'event': this.toggleEvent(it.event, it.on); return;
      case 'reset': this.reset(); this.ui.chat('bot', 'Search cleared.'); return;
      case 'stop': this.character.stop(); if (this.runner) this.runner.playing = false; this.ui.chat('bot', 'Stopped.'); return;
      case 'whereami': {
        const n = G.node(this.character.nearestNode());
        const d = this.assistant.describe(n.id);
        this.ui.chat('bot', `📍 You are near <b>${d.title}</b> (${d.where}). ${d.info}`);
        return;
      }
      case 'algorithm': this.setAlgo(it.algorithms[0]); this.ui.chat('bot', `Algorithm set to <b>${ALGORITHMS[it.algorithms[0]].name}</b>.`); return;
      default: break;
    }
    if (!it.goal) {
      this.ui.chat('bot', `I couldn't find a campus location in that. ${this.assistant.helpText()}`);
      return;
    }
    if (it.avoidStairs && !this.state.avoidStairs) {
      this.state.avoidStairs = it.avoidStairs;
      this.view.stepFree = it.avoidStairs;
      this._applyConditions();
    }
    const start = it.start || this.character.nearestNode();
    if (it.start) this.setStart(it.start, true); else this._updateStartSelection(start);
    this.setGoal(it.goal);
    const d = this.assistant.describe(it.goal);
    if (it.type === 'benchmark') { this.compare(ALGORITHM_ORDER); return; }
    if (it.type === 'compare') { this.compare(it.algorithms); return; }
    if (it.algorithms.length) this.setAlgo(it.algorithms[0]);
    const intro = it.type === 'where'
      ? `📍 <b>${d.title}</b> is in the ${d.where}. ${d.info}<br>Planning a route from ${G.node(start).name}…`
      : `On it — routing from <b>${G.node(start).name}</b> to <b>${d.title}</b> with ${ALGORITHMS[this.state.algo].short}${this.state.avoidStairs ? ', avoiding stairs' : ''}.`;
    if (it.type === 'where') this.rig?.focusOn(new THREE.Vector3(G.node(it.goal).x, 0, G.node(it.goal).z), 110);
    this.startSearch({ chat: intro });
  }

  /* ============================================================== misc UI */
  setTimeOfDay(mode) {
    this.env?.setTimeOfDay(mode);
    document.querySelectorAll('#todSeg button').forEach((b) => b.classList.toggle('active', b.dataset.tod === mode));
  }

  setCamera(mode) {
    if (!this.rig) return;
    this.rig.setMode(mode);
    document.querySelectorAll('#camSeg button').forEach((b) => b.classList.toggle('active', b.dataset.cam === mode));
  }

  reset() {
    this.character.stop();
    this._invalidate();
  }

  _setPanelCollapsed(id, collapsed) {
    const panel = $(id);
    panel.classList.toggle('collapsed', collapsed);
    document.body.classList.toggle(id === 'leftPanel' ? 'left-collapsed' : 'right-collapsed', collapsed);
    panel.querySelector('.collapse').setAttribute('aria-expanded', String(!collapsed));
    if (!collapsed && matchMedia('(max-width: 700px)').matches) {
      this._setPanelCollapsed(id === 'leftPanel' ? 'rightDrawer' : 'leftPanel', true);
    }
  }

  _setupCompactLayout() {
    const compact = matchMedia('(max-width: 700px)');
    const sync = () => {
      this._setPanelCollapsed('rightDrawer', compact.matches);
      this._setPanelCollapsed('leftPanel', compact.matches && !this.renderer);
    };
    compact.addEventListener('change', sync);
    sync();
  }

  _bindUI() {
    document.querySelectorAll('#todSeg button').forEach((b) => b.addEventListener('click', () => this.setTimeOfDay(b.dataset.tod)));
    document.querySelectorAll('#camSeg button').forEach((b) => b.addEventListener('click', () => this.setCamera(b.dataset.cam)));
    $('tgGraph').addEventListener('click', () => this.toggleGraph());
    $('tgLabels').addEventListener('click', () => this.cycleLabels());
    $('tgXray').addEventListener('click', () => this.toggleXray());
    $('tgFx').addEventListener('click', () => this._toggleGraphics());
    $('btnCleanView').addEventListener('click', () => this.toggleCleanView());
    $('btnExitCleanView').addEventListener('click', () => this.toggleCleanView());
    $('btnHelp').addEventListener('click', () => { $('helpModal').hidden = false; });
    $('helpClose').addEventListener('click', () => { $('helpModal').hidden = true; });
    $('helpModal').addEventListener('click', (e) => { if (e.target.id === 'helpModal') $('helpModal').hidden = true; });
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === b.dataset.tab));
      if (b.dataset.tab === 'tabTree') this.tree.resize();
    }));
    document.querySelectorAll('.collapse').forEach((b) => b.addEventListener('click', () => {
      this._setPanelCollapsed(b.dataset.target, !$(b.dataset.target).classList.contains('collapsed'));
    }));
    $('treeFit').addEventListener('click', () => this.tree.fit());
    $('btnRunAll').addEventListener('click', () => this.compare(ALGORITHM_ORDER, false));
    $('btnCsv').addEventListener('click', () => this.ui.exportCSV());
    $('btnClearBench').addEventListener('click', () => this.ui.clearBench());
    $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('chatInput').value; $('chatInput').value = ''; this.ask(v); });
    document.querySelectorAll('#chips button').forEach((b) => b.addEventListener('click', () => this.ask(b.textContent)));
    $('btnVoice').addEventListener('click', (e) => {
      this.state.voice = !this.state.voice;
      e.currentTarget.textContent = this.state.voice ? '🔊' : '🔈';
      e.currentTarget.classList.toggle('active', this.state.voice);
      if (!this.state.voice && 'speechSynthesis' in window) speechSynthesis.cancel();
    });
    const mic = $('btnMic');
    if (!SmartAssistant.canListen) { mic.disabled = true; mic.title = 'Speech recognition is not supported in this browser (try Chrome / Edge)'; }
    mic.addEventListener('click', () => {
      mic.classList.add('listening');
      this.assistant.listen((t) => { $('chatInput').value = t; this.ask(t); }, () => mic.classList.remove('listening'));
    });
    $('contextMenu').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === 'start') this.setStart(id, true);
      if (b.dataset.act === 'goal') this.setGoal(id);
      if (b.dataset.act === 'go') { this.setStart(this.character.nearestNode(), false); this.setGoal(id); this.startSearch(); }
      this.ui.hideMenu();
    });
  }

  togglePause() {
    if (!this.runner || this.runner.done) return;
    this.runner.playing = !this.runner.playing;
    $('btnPause').textContent = this.runner.playing ? '⏸ Pause' : '▶ Resume';
  }
  toggleGraph() {
    const show = !this.overlay.visible;
    this.overlay.setVisible(show);
    $('legend').hidden = !show;
    $('tgGraph').classList.toggle('active', show);
  }
  cycleLabels() {
    const enabled = this.state.labelsOn = !this.state.labelsOn;
    this._updateSceneLabels();
    const toggle = $('tgLabels');

    toggle.classList.toggle('active', enabled);
    toggle.setAttribute('aria-pressed', String(enabled));
  }
  _updateSceneLabels() {
    const enabled = !this.cleanView && this.state.labelsOn;
    this.labelElements.toggleAttribute('hidden', !enabled);
    for (const object of this.campus.labelObjects) object.visible = enabled;
    for (const object of this.bLabels) object.visible = enabled && this.rig?.mode === 'drone';
    this.overlay.setLabelMode(enabled ? 'smart' : 'off');
    if (!enabled) $('hoverTip').hidden = true;
    this.mouse.moved = true;
  }
  toggleCleanView() {
    this.cleanView = !this.cleanView;
    if (!this.cleanView) $('tourBar').hidden = true;
    document.body.classList.toggle('clean-view', this.cleanView);
    this.overlay.group.visible = !this.cleanView;
    $('btnExitCleanView').hidden = !this.cleanView;
    this.ui.hideMenu();
    this._updateSceneLabels();
    $(this.cleanView ? 'btnExitCleanView' : 'btnCleanView').focus();
  }
  toggleXray() { this.state.xray = !this.state.xray; $('tgXray').classList.toggle('active', this.state.xray); }

  /* ============================================================= pointer */
  _bindPointer() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => { this.mouse.down = { x: e.clientX, y: e.clientY }; this.ui.hideMenu(); });
    dom.addEventListener('pointerup', (e) => {
      const d = this.mouse.down;
      this.mouse.down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || e.button !== 0) return;
      this._click(e.clientX, e.clientY);
    });
    dom.addEventListener('pointermove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.moved = true; });
    dom.addEventListener('pointerleave', () => { $('hoverTip').hidden = true; this.overlay.setHover(null); });
  }

  _ray(x, y) {
    this.raycaster.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), this.camera);
    return this.raycaster;
  }

  _click(x, y) {
    if (this.cleanView) return;
    const rc = this._ray(x, y);
    const nodeHit = this.overlay.visible ? rc.intersectObjects(this.overlay.pickables, false)[0] : null;
    const bHit = rc.intersectObjects(this.campus.pickables, false).find((hit) => {
      const object = hit.object;
      const material = Array.isArray(object.material) ? object.material[hit.face?.materialIndex ?? 0] : object.material;
      if (!object.visible || (material?.transparent && material.opacity <= 0.05)) return false;
      return !material?.clippingPlanes?.some((plane) => plane.distanceToPoint(hit.point) < 0);
    });
    const G = this.graph;
    if (nodeHit && (!bHit || nodeHit.distance < bHit.distance + 6)) {
      const id = this.overlay.nodeIdFromHit(nodeHit);
      const n = G.node(id);
      const d = this.assistant.describe(id);
      this.ui.contextMenu(x, y, `<h4>${n.name}</h4><div class="sub">${d.where} · (${n.x}, ${n.y}, ${n.z})</div>${d.info ? `<p>${d.info}</p>` : ''}
        <div class="acts"><button data-act="start" data-id="${id}">🚩 Set S₀</button><button data-act="goal" data-id="${id}">🎯 Set S<sub>G</sub></button><button class="go" data-act="go" data-id="${id}">🚶 Navigate here</button></div>`);
      return;
    }
    if (bHit) {
      const b = BUILDINGS[bHit.object.userData.buildingId];
      const rooms = G.nodeList.filter((n) => n.building === b.id && (n.key || n.kind === 'entrance'));
      this.ui.contextMenu(x, y, `<h4>${b.name}</h4><div class="sub">${b.subtitle}</div><p>${b.info}</p>` +
        rooms.map((n) => `<div class="room"><span>${n.short}${n.floor ? ` · ${floorName(n.floor)}` : ''}</span><button data-act="start" data-id="${n.id}">S₀</button><button data-act="goal" data-id="${n.id}">S<sub>G</sub></button><button class="go" data-act="go" data-id="${n.id}">Go</button></div>`).join(''));
    }
  }

  _hover() {
    if (this.cleanView || !this.mouse.moved || this.mouse.down) return;
    this.mouse.moved = false;
    if (!this.overlay.visible) return;
    const hit = this._ray(this.mouse.x, this.mouse.y).intersectObjects(this.overlay.pickables, false)[0];
    const id = this.overlay.nodeIdFromHit(hit);
    this.overlay.setHover(id);
    const tip = $('hoverTip');
    this.renderer.domElement.style.cursor = id ? 'pointer' : '';
    if (!id || !this.state.labelsOn) { tip.hidden = true; return; }
    const n = this.graph.node(id), inf = this.overlay.info.get(id);
    tip.hidden = false;
    tip.innerHTML = `<b>${n.name}</b>${n.building ? `<br>${BUILDINGS[n.building].name} · ${floorName(n.floor)}` : ''}${inf ? `<br>g ${inf.g.toFixed(1)} · h ${inf.h.toFixed(1)} · f ${inf.f.toFixed(1)}` : `<br>h(n) = ${this.graph.dist(id, this.state.goal).toFixed(1)}`}`;
    tip.style.left = `${this.mouse.x + 14}px`;
    tip.style.top = `${this.mouse.y + 14}px`;
  }

  /* ============================================================ keyboard */
  _bindKeys() {
    this.keys = new Set();
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLButtonElement && ['Enter', ' '].includes(e.key)) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      if (k === '1') this.setCamera('third');
      if (k === '2') this.setCamera('drone');
      if (k === '3' || k === 'v') this.setCamera('first');
      if (k === ' ') this.togglePause();
      if (k === 'n') $('btnStep').click();
      if (k === 'r') this.reset();
      if (k === 'g' && this.renderer) this.toggleGraph();
      if (k === 'l') this.cycleLabels();
      if (k === 'c' || (k === 'escape' && this.cleanView)) this.toggleCleanView();
      if (k === 'x') this.toggleXray();
      if (k === 't' && this.renderer) this.setTimeOfDay(LIGHTING_MODES[(LIGHTING_MODES.indexOf(this.env?.mode) + 1) % LIGHTING_MODES.length]);
      if (k === 'h') $('helpModal').hidden = !$('helpModal').hidden;
      if (k === 'enter') { e.preventDefault(); $('chatInput').focus(); }
      if (k === 'escape') { this.ui.hideMenu(); $('helpModal').hidden = true; }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
  }

  _manualInput() {
    const K = this.keys;
    const f = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0);
    const r = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0);
    if ((f || r) && this.character.isWalking) this.character.stop();
    this.character.setManualInput(f, r, K.has('shift'));
    if ((f || r) && this.rig?.mode === 'drone' && !this._hintedCam) { this._hintedCam = true; this.ui.toast('Tip: press <kbd>1</kbd> for the third-person camera'); }
    return Boolean(f || r);
  }

  /* ============================================================== frame */
  _frame() {
    const dt = Math.min(0.1, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    // search playback
    const R = this.runner;
    if (R && R.playing && !R.done) {
      const sps = SPEEDS[this.state.speed];
      if (!Number.isFinite(sps)) this._drain();
      else {
        R.acc += dt;
        let guard = 0;
        while (R.acc >= 1 / sps && !R.done && guard++ < 10) { R.acc -= 1 / sps; this.stepOnce(); }
      }
    }
    if (this._pendingGhosts && (!this.runner || this.runner.done)) { this.overlay.setGhostPaths(this._pendingGhosts); this._pendingGhosts = null; }
    const steering = this._manualInput();
    this.character.update(dt, this.rig?.yaw ?? Math.PI);
    if (steering && this.character.speedNow > 0.05) this.manualStartDirty = true;
    const { x, z } = this.character.position;
    const location = `translate(${x.toFixed(1)} ${z.toFixed(1)})`;
    if (this.mapLocation !== location) {
      $('mapPlayer').setAttribute('transform', location);
      this.mapLocation = location;
    }
    if (!this.renderer) return;
    this.rig.update(dt);
    this.campus.world?.update(dt);
    this._fadeOccluders();
    this.env.update(dt, this.camera);
    this.campus.update(dt, t, this.camera);
    this.overlay.update(dt, t, this.camera);
    for (const o of this.bLabels) o.visible = !this.cleanView && this.rig?.mode === 'drone' && this.state.labelsOn;
    this._hover();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    if (this.capturePhoto) {
      const capture = this.capturePhoto;
      this.capturePhoto = null;
      capture(this.renderer.domElement);
    }
    if (!this.cleanView && this.state.labelsOn) this.labels.render(this.scene, this.camera);
  }

  /** Buildings between the camera and the avatar (or containing it) turn see-through. */
  _fadeOccluders() {
    const c = this.character.position, cam = this.camera.position;
    const head = this.cutawayHead.copy(c);
    head.y += 1.2;
    const ray = this.cutawayRay;
    ray.origin.copy(cam);
    ray.direction.subVectors(head, cam).normalize();
    const dist = cam.distanceTo(head);
    for (const [id, rec] of this.campus.buildings) {
      const building = BUILDINGS[id];
      const entry = this.graph.node(building.entryNode);
      const footprint = building.footprint;
      const inside = c.x > footprint.x0 && c.x < footprint.x1 && c.z > footprint.z0 && c.z < footprint.z1;
      const atEntrance = Math.hypot(c.x - entry.x, c.y - entry.y, c.z - entry.z) <= 3;
      const inspectInterior = this.rig?.mode !== 'drone' || dist < 35;
      const ceiling = this.rig?.mode === 'drone' && inspectInterior && (inside || atEntrance)
        ? Math.max(building.baseY, c.y) + Math.min(3.1, building.floorH - 0.4)
        : Infinity;
      let f = 1;
      if (this.state.xray) f = 0.22;
      else if (inspectInterior && (inside || atEntrance || this.rig?.mode !== 'drone')) {
        const hit = ray.intersectBox(rec.box, this.cutawayHit);
        if (hit && !rec.box.containsPoint(cam) && cam.distanceTo(hit) < dist - 0.2) f = 0.18;
      }
      this.campus.setFadeTarget(id, f, ceiling);
    }
  }

  /* ==================================================== automation hooks */
  _autotest() {
    // e.g. index.html?algo=bfs&start=GATE&goal=LIBRARY&autorun=1&speed=8&cam=third&tod=night&events=rain
    for (const event of new Set((params.get('events') ?? '').split(','))) {
      if (Object.prototype.hasOwnProperty.call(EVENTS, event)) this.toggleEvent(event, true);
    }
    const start = params.get('start'), goal = params.get('goal'), algo = params.get('algo');
    const cam = params.get('cam'), speed = params.get('speed');
    if (this.graph.node(start)) this.setStart(start);
    if (this.graph.node(goal)) this.setGoal(goal);
    if (ALGORITHM_ORDER.includes(algo)) this.setAlgo(algo);
    if (speed !== null && /^[0-8]$/.test(speed)) {
      $('speed').value = speed;
      $('speed').dispatchEvent(new Event('input'));
    }
    this.setCamera(CAMERA_MODES.includes(cam) ? cam : 'third');
    if (this.rig?.transition) this.rig.transition.t = 1;
    if (this.rig?.mode !== 'drone') this.toggleGraph();
    if (params.get('ask')) this.ask(params.get('ask'));
    else if (params.get('autorun')) this.startSearch({ instant: params.get('speed') === '8' });
    if (params.get('walkto')) { this.lastResult && this.walk(); }
    if (params.has('tab')) [...document.querySelectorAll('[data-tab]')].find((button) => button.dataset.tab === params.get('tab'))?.click();
    if (params.has('test')) setTimeout(() => { if (!window.__errors.length) document.title = `OK frames`; }, 3000);
  }
}

const app = new App();
window.app = app;
app.init().catch((err) => {
  console.error(err);
  window.__smiuFail(`<b>Initialisation failed:</b><br><code>${String(err.message || err).replace(/</g, '&lt;')}</code><br>Open the extracted index.html in a current browser.`);
});
