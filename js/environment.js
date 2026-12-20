/**
 * environment.js — sky, sun/moon, hemisphere light, fog, image-based lighting,
 * Day / Golden Hour / Night transitions and the rain particle system.
 */
import * as THREE from 'three';
import { mulberry32 } from './textures.js';

const PRESETS = {
  day: {
    sunElev: 47, sunAzim: 143, sunColor: '#fff0d8', sunInt: 2.58,
    hemiSky: '#d4e6ff', hemiGround: '#6c6650', hemiInt: 0.83,
    rimColor: '#a9d3ff', rimInt: 0.22,
    top: '#226bb6', horizon: '#badcf6', bottom: '#a2aaad',
    cloud: '#f1eee9', cloudInt: 0.34,
    fog: '#c1d7ea', fogDensity: 0.0018, exposure: 1.12,
    night: 0, golden: 0, sunGlow: 0.35, sunDisc: 1.0, stars: 0, envInt: 0.75,
  },
  golden: {
    sunElev: 13, sunAzim: 307, sunColor: '#ffd3a2', sunInt: 2.85,
    hemiSky: '#9daecb', hemiGround: '#9b7858', hemiInt: 0.74,
    rimColor: '#d0b8cb', rimInt: 0.38,
    top: '#3f597d', horizon: '#eab69c', bottom: '#917a71',
    cloud: '#ddc0b7', cloudInt: 0.42,
    fog: '#c3afa8', fogDensity: 0.0025, exposure: 1.12,
    night: 0.2, golden: 1, sunGlow: 1.0, sunDisc: 1.3, stars: 0, envInt: 0.7,
  },
  night: {
    sunElev: 40, sunAzim: 205, sunColor: '#a8bdff', sunInt: 0.56,
    hemiSky: '#677999', hemiGround: '#38313a', hemiInt: 0.67,
    rimColor: '#819ac1', rimInt: 0.32,
    top: '#0b1425', horizon: '#303e57', bottom: '#121a2b',
    cloud: '#3d4a6f', cloudInt: 0.22,
    fog: '#1a2846', fogDensity: 0.00315, exposure: 1.12,
    night: 1, golden: 0, sunGlow: 0.0, sunDisc: 0.0, stars: 1, envInt: 0.45,
  },
};
const RAIN_GREY = new THREE.Color('#7d8794');

function sunDirection(elevDeg, azimDeg, out = new THREE.Vector3()) {
  const e = THREE.MathUtils.degToRad(elevDeg), a = THREE.MathUtils.degToRad(azimDeg);
  return out.set(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)).normalize();
}

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;            // keep the dome on the far plane
}`;
const SKY_FRAG = /* glsl */`
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
uniform vec3 uSunColor; uniform vec3 uSunDir;
uniform vec3 uCloud; uniform float uCloudInt;
uniform float uSunGlow; uniform float uSunDisc; uniform float uIntensity;
varying vec3 vDir;
float cloudHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float cloudNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cloudHash(i), cloudHash(i + vec2(1.0, 0.0)), f.x),
             mix(cloudHash(i + vec2(0.0, 1.0)), cloudHash(i + 1.0), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5))
                     : mix(uHorizon, uBottom, pow(clamp(-h, 0.0, 1.0), 0.35));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  if (h > 0.02) {
    vec2 uv = d.xz / (0.35 + h) * vec2(2.6, 4.7) + vec2(5.1, 13.4);
    float pattern = 0.7 * cloudNoise(uv) + 0.3 * cloudNoise(uv * 2.2);
    float cloud = smoothstep(0.49, 0.78, pattern) * smoothstep(0.02, 0.24, h);
    vec3 cloudLight = uCloud + uSunColor * pow(s, 11.0) * uSunGlow * 0.18;
    col = mix(col, cloudLight, cloud * uCloudInt);
  }
  float disc = smoothstep(0.99984, 0.99996, s);
  float haze = pow(s, 32.0) * 0.22 + pow(s, 11.0) * 0.18 + pow(s, 4.0) * 0.06;
  col += uSunColor * (disc * 6.0 * uSunDisc + haze * uSunGlow);
  gl_FragColor = vec4(col * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RAIN_VERT = /* glsl */`
attribute float aEnd;
uniform float uTime; uniform vec3 uCam; uniform float uSize; uniform float uHeight; uniform float uSpeed; uniform float uLen;
uniform vec2 uWind;
varying float vAlpha;
void main() {
  vec3 o = position;
  vec3 p;
  p.x = uCam.x - uSize * 0.5 + mod(o.x - (uCam.x - uSize * 0.5), uSize);
  p.z = uCam.z - uSize * 0.5 + mod(o.z - (uCam.z - uSize * 0.5), uSize);
  float base = max(uCam.y - uHeight * 0.4, -2.0);
  p.y = base + mod(o.y - uTime * uSpeed - base, uHeight);
  p += vec3(uWind.x, 1.0, uWind.y) * uLen * aEnd;
  vAlpha = 1.0 - smoothstep(uSize * 0.2, uSize * 0.5, distance(p.xz, uCam.xz));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uOpacity;
varying float vAlpha;
void main() { gl_FragColor = vec4(uColor, uOpacity * vAlpha); }`;

function moonTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const shading = ctx.createRadialGradient(46, 43, 2, 64, 64, 59);
  shading.addColorStop(0, '#fff9e8');
  shading.addColorStop(0.58, '#eae8df');
  shading.addColorStop(0.91, '#dadce0');
  shading.addColorStop(1, 'rgba(212,219,231,0)');
  ctx.fillStyle = shading;
  ctx.fillRect(0, 0, size, size);
  const rand = mulberry32(286);
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 35; i++) {
    ctx.fillStyle = i % 4 ? 'rgba(82,90,103,0.055)' : 'rgba(117,112,105,0.13)';
    ctx.beginPath();
    ctx.ellipse(18 + rand() * 91, 17 + rand() * 94, 1 + rand() * 11, 1 + rand() * 7, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Environment {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.mode = 'day';
    this.rainTarget = 0;
    this.rain = 0;
    this.time = 0;
    this.listeners = [];
    this.cur = this._clonePreset(PRESETS.day);
    this.from = null;
    this.to = null;
    this.t = 1;

    // --- sky dome (one instance in the scene, one in a private scene for IBL)
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uCloud: { value: new THREE.Color() }, uCloudInt: { value: 0 },
        uSunGlow: { value: 0 }, uSunDisc: { value: 0 }, uIntensity: { value: 1 },
      },
    });
    const skyGeo = new THREE.SphereGeometry(1500, 48, 24);
    this.sky = new THREE.Mesh(skyGeo, this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(skyGeo, this.skyMat));
    this.pmrem = null;
    this.envRT = null;

    // --- stars + moon
    this.celestial = new THREE.Group();
    scene.add(this.celestial);
    const rand = mulberry32(7);
    const sp = [];
    for (let i = 0; i < 1600; i++) {
      const u = rand() * 2 - 1, th = rand() * Math.PI * 2, y = Math.abs(u) * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y);
      sp.push(Math.cos(th) * r * 1400, y * 1400, Math.sin(th) * r * 1400);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.starsMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.stars = new THREE.Points(sg, this.starsMat);
    this.stars.frustumCulled = false;
    this.celestial.add(this.stars);

    // --- lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = false;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -135; sc.right = 135; sc.top = 135; sc.bottom = -135; sc.near = 10; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.target.position.set(0, 0, 0);
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    this.rim = new THREE.DirectionalLight(0xa9d3ff, 0.22);
    this.rim.position.set(-45, 38, 70);
    scene.add(this.hemi, this.rim);
    scene.fog = new THREE.FogExp2(0xbcd5ec, PRESETS.day.fogDensity);

    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.moon.scale.setScalar(28);
    this.celestial.add(this.moon);

    // --- rain
    const N = 9000;
    const pos = new Float32Array(N * 6), end = new Float32Array(N * 2);
    const rr = mulberry32(99);
    for (let i = 0; i < N; i++) {
      const x = rr() * 140, y = rr() * 70, z = rr() * 140;
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0; end[i * 2 + 1] = 1;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSize: { value: 140 }, uHeight: { value: 70 },
        uSpeed: { value: 26 }, uLen: { value: 0.9 }, uWind: { value: new THREE.Vector2(0.18, 0.08) },
        uColor: { value: new THREE.Color('#c4d3e6') }, uOpacity: { value: 0 },
      },
    });
    this.rainMesh = new THREE.LineSegments(rg, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    scene.add(this.rainMesh);

    this._apply(true);
  }

  setHighQuality(high) {
    this.renderer.shadowMap.enabled = this.sun.castShadow = high;
    if (high) {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this._rebuildEnvMap();
    } else {
      this.scene.environment = null;
      this.envRT.dispose();
      this.pmrem.dispose();
      this.sun.shadow.dispose();
      this.sun.shadow.map = this.envRT = this.pmrem = null;
    }
    this._apply(true);
  }

  _clonePreset(p) {
    const o = {};
    for (const [k, v] of Object.entries(p)) o[k] = typeof v === 'string' ? new THREE.Color(v) : v;
    return o;
  }

  onChange(fn) { this.listeners.push(fn); }

  get state() {
    return { high: !!this.pmrem, mode: this.mode, night: this.cur.night, golden: this.cur.golden, rain: this.rain };
  }

  /** Switch to 'day' | 'golden' | 'night' with a smooth ~2.5 s transition. */
  setTimeOfDay(mode, instant = false) {
    if (!PRESETS[mode]) return;
    if (mode === this.mode && this.t === 1) return;
    this.mode = mode;
    this.from = {};
    for (const [k, v] of Object.entries(this.cur)) {
      this.from[k] = v instanceof THREE.Color ? v.clone() : v;
      if (v instanceof THREE.Color) this.cur[k] = v.clone();   // never share Color objects between states
    }
    this.to = this._clonePreset(PRESETS[mode]);
    // shortest azimuth path
    let dA = this.to.sunAzim - this.from.sunAzim;
    if (dA > 180) this.to.sunAzim -= 360; else if (dA < -180) this.to.sunAzim += 360;
    this.t = instant ? 1 : 0;
    if (instant) { this.cur = this.to; this._apply(true); this._rebuildEnvMap(); }
  }

  setRain(on) { this.rainTarget = on ? 1 : 0; }

  _apply(force = false) {
    const c = this.cur, rain = this.rain;
    const dir = sunDirection(c.sunElev, c.sunAzim);
    this.sunDir = dir;
    this.sun.position.copy(dir).multiplyScalar(250);
    this.sun.color.copy(c.sunColor);
    this.sun.intensity = c.sunInt * (1 - 0.62 * rain);
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    // Replace the expensive sky reflections with soft fill light in Lite.
    this.hemi.intensity = (c.hemiInt + (this.pmrem ? 0 : c.envInt)) * (1 - 0.15 * rain);
    this.rim.color.copy(c.rimColor);
    this.rim.intensity = c.rimInt * (1 - 0.58 * rain);
    this.rim.position.set(-dir.x * 90, 45, -dir.z * 90);
    const u = this.skyMat.uniforms;
    const grey = RAIN_GREY.clone().multiplyScalar(0.25 + 0.75 * (1 - c.night));
    u.uTop.value.copy(c.top).lerp(grey, rain * 0.65);
    u.uHorizon.value.copy(c.horizon).lerp(grey, rain * 0.55);
    u.uBottom.value.copy(c.bottom).lerp(grey, rain * 0.4);
    u.uSunColor.value.copy(c.sunColor);
    u.uSunDir.value.copy(dir);
    u.uCloud.value.copy(c.cloud).lerp(grey, rain * 0.46);
    u.uCloudInt.value = c.cloudInt + rain * 0.14;
    u.uSunGlow.value = c.sunGlow * (1 - rain);
    u.uSunDisc.value = c.sunDisc * (1 - rain);
    const fog = this.scene.fog;
    fog.color.copy(c.fog).lerp(grey, rain * 0.6);
    fog.density = c.fogDensity + rain * 0.0019;
    this.renderer.toneMappingExposure = c.exposure;
    this.starsMat.opacity = c.stars * (1 - rain);
    this.moon.material.opacity = c.night * (1 - rain) * 0.95;
    this.moon.position.copy(dir).multiplyScalar(1200);
    this.rainMat.uniforms.uOpacity.value = 0.42 * rain;
    this.rainMesh.visible = rain > 0.01;
    for (const fn of this.listeners) fn(this.state, force);
  }

  _rebuildEnvMap() {
    if (!this.pmrem) return;
    const u = this.skyMat.uniforms;
    const prev = u.uIntensity.value;
    u.uIntensity.value = this.cur.envInt;
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 3000);
    u.uIntensity.value = prev;
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }

  update(dt, camera) {
    this.time += dt;
    let changed = false;
    if (this.t < 1 && this.to) {
      this.t = Math.min(1, this.t + dt / 2.5);
      const k = this.t * this.t * (3 - 2 * this.t);
      for (const key of Object.keys(this.to)) {
        const a = this.from[key], b = this.to[key];
        if (b instanceof THREE.Color) this.cur[key].copy(a).lerp(b, k);
        else this.cur[key] = a + (b - a) * k;
      }
      changed = true;
      if (this.t >= 1) { this.cur.sunAzim = ((this.cur.sunAzim % 360) + 360) % 360; this._envDirty = true; }
    }
    if (Math.abs(this.rain - this.rainTarget) > 1e-3) {
      this.rain += Math.sign(this.rainTarget - this.rain) * Math.min(Math.abs(this.rainTarget - this.rain), dt / 1.8);
      changed = true;
      if (Math.abs(this.rain - this.rainTarget) <= 1e-3) { this.rain = this.rainTarget; this._envDirty = true; }
    }
    if (changed) this._apply();
    if (this._envDirty) { this._envDirty = false; this._rebuildEnvMap(); }
    // celestial objects follow the camera so they never clip
    this.sky.position.copy(camera.position);
    this.celestial.position.copy(camera.position);
    if (this.rainMesh.visible) {
      this.rainMat.uniforms.uTime.value = this.time;
      this.rainMat.uniforms.uCam.value.copy(camera.position);
    }
  }
}
