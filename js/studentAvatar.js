import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const damp = (k, dt) => 1 - Math.exp(-k * dt);

export class StudentAvatar {
  constructor() {
    const fabric = (color, roughness = 0.84) => new THREE.MeshStandardMaterial({ color, roughness });
    const skin = fabric(0xa96d4a, 0.58), hair = fabric(0x1c181b), shirt = fabric(0x6397d1);
    const seams = fabric(0x355b88), denim = fabric(0x343a46), rubber = fabric(0xbeb6a0, 0.74);
    const canvas = fabric(0x41495a), canvasTrim = fabric(0x232934), shoe = fabric(0x272b34);
    const dark = fabric(0x191820), paper = fabric(0xdde2dc);
    const sphere = new THREE.SphereGeometry(1, 16, 12);
    const part = (parent, geometry, material, x, y, z, casts = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const oval = (parent, material, x, y, z, rx, ry, rz, casts) => {
      const mesh = part(parent, sphere, material, x, y, z, casts);
      mesh.scale.set(rx, ry, rz);
      return mesh;
    };
    const softBox = (parent, material, x, y, z, w, h, d, radius = 0.02) =>
      part(parent, new RoundedBoxGeometry(w, h, d, 2, radius), material, x, y, z);
    const joint = (parent, x, y, z = 0) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      parent.add(group);
      return group;
    };
    this.root = new THREE.Group();
    this.root.name = 'Campus student';
    this.body = joint(this.root, 0, 0);
    this.hips = joint(this.body, 0, 0.939);
    this.torso = joint(this.hips, 0, 0);
    oval(this.hips, denim, 0, 0.005, -0.005, 0.16, 0.105, 0.102);

    // An elliptical shirt cross-section with distinct waist, chest and shoulders.
    const tailoring = [[0, 0.055], [0.145, 0.065], [0.16, 0.16], [0.195, 0.37],
      [0.201, 0.49], [0.187, 0.533], [0.105, 0.557], [0.064, 0.579], [0, 0.58]];
    const uniform = new THREE.LatheGeometry(tailoring.map(([r, y]) => new THREE.Vector2(r, y)), 24);
    uniform.scale(1, 1, 0.63);
    part(this.torso, uniform, shirt, 0, 0, 0);
    softBox(this.torso, seams, 0, 0.32, 0.12, 0.012, 0.4, 0.009, 0.003);
    // SMIU lanyard, ID card and folded collar.
    const lanyard = fabric(0x88283d), zip = fabric(0x8894a1);
    softBox(this.torso, paper, 0, 0.268, 0.143, 0.074, 0.094, 0.008, 0.005);
    softBox(this.torso, seams, 0, 0.295, 0.149, 0.070, 0.016, 0.003, 0.001);
    for (const side of [-1, 1]) {
      softBox(this.torso, shirt, side * 0.052, 0.525, 0.081, 0.076, 0.082, 0.031, 0.008).rotation.z = side * 0.47;
      softBox(this.torso, lanyard, side * 0.039, 0.417, 0.136, 0.012, 0.231, 0.008, 0.002).rotation.z = -side * 0.31;
    }
    softBox(this.torso, canvas, 0, 0.303, -0.177, 0.325, 0.438, 0.17, 0.062);
    softBox(this.torso, canvasTrim, 0, 0.205, -0.262, 0.273, 0.165, 0.063, 0.025);
    softBox(this.torso, zip, 0, 0.263, -0.294, 0.236, 0.006, 0.005, 0.002);
    softBox(this.torso, zip, -0.087, 0.248, -0.299, 0.011, 0.032, 0.004, 0.002);
    softBox(this.torso, canvasTrim, 0, 0.37, -0.261, 0.091, 0.038, 0.009, 0.004);
    part(this.torso, new THREE.TorusGeometry(0.045, 0.009, 6, 10, Math.PI), canvasTrim, 0, 0.516, -0.17);
    for (const side of [-1, 1]) {
      const strap = new THREE.CatmullRomCurve3([[side * 0.123, 0.17, 0.106], [side * 0.131, 0.40, 0.121],
        [side * 0.134, 0.535, 0.059], [side * 0.13, 0.538, -0.062], [side * 0.115, 0.455, -0.172]]
        .map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      part(this.torso, new THREE.TubeGeometry(strap, 16, 0.021, 8, false), canvasTrim, 0, 0, 0);
    }

    this.neck = joint(this.torso, 0, 0.55);
    part(this.neck, new THREE.CylinderGeometry(0.046, 0.055, 0.104, 12), skin, 0, 0.038, 0);
    oval(this.neck, skin, 0, 0.159, 0.004, 0.088, 0.119, 0.085);
    oval(this.neck, skin, 0, 0.101, 0.028, 0.067, 0.056, 0.056);
    const hairline = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const cap = part(this.neck, hairline, hair, 0, 0.185, -0.011);
    cap.scale.set(0.092, 0.107, 0.089);
    cap.rotation.x = -0.18;
    oval(this.neck, hair, -0.022, 0.258, 0.026, 0.063, 0.035, 0.062);
    for (const side of [-1, 1]) {
      oval(this.neck, skin, 0.087 * side, 0.154, 0.001, 0.016, 0.03, 0.014);
      oval(this.neck, dark, 0.032 * side, 0.168, 0.078, 0.009, 0.004, 0.004, false);
      oval(this.neck, hair, 0.032 * side, 0.178, 0.077, 0.013, 0.003, 0.004, false);
    }
    oval(this.neck, skin, 0, 0.149, 0.081, 0.014, 0.023, 0.015);
    oval(this.neck, dark, 0, 0.115, 0.078, 0.018, 0.002, 0.004, false);

    // Tapered sleeves and trouser legs stay joined as the elbows and knees bend.
    const taper = (parent, mat, profile) => {
      const g = new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), 12);
      part(parent, g, mat, 0, 0, 0);
    };
    const pair = (side) => {
      const upper = joint(this.torso, side * 0.208, 0.489, 0);
      const lower = joint(upper, 0, -0.258);
      taper(upper, shirt, [[-0.303,0.048],[-0.228,0.058],[-0.08,0.066],[0.006,0.07],[0.048,0.049],[0.062,0]]);
      oval(lower, skin, 0, -0.084, 0.004, 0.046, 0.137, 0.046);
      part(lower, new THREE.CylinderGeometry(0.061, 0.055, 0.048, 12), shirt, 0, -0.044, 0.005);
      oval(lower, skin, 0, -0.248, 0.017, 0.039, 0.063, 0.024);
      oval(lower, skin, side * -0.029, -0.233, 0.031, 0.015, 0.032, 0.017);
      return { upper, lower };
    };
    this.armL = pair(1);
    this.armR = pair(-1);
    const leg = (side) => {
      const upper = joint(this.hips, side * 0.094, 0);
      const lower = joint(upper, 0, -0.438);
      const foot = joint(lower, 0, -0.438);
      taper(upper, denim, [[-0.485,0.036],[-0.446,0.064],[-0.255,0.075],[-0.092,0.093],[0,0.09],[0.079,0.04]]);
      taper(lower, denim, [[-0.439,0.058],[-0.399,0.061],[-0.31,0.055],[-0.14,0.069],[0,0.064],[0.047,0.044]]);
      softBox(foot, rubber, 0, -0.039, 0.047, 0.13, 0.048, 0.251, 0.018);
      oval(foot, shoe, 0, -0.003, 0.062, 0.064, 0.04, 0.117);
      softBox(foot, rubber, 0, 0.033, 0.079, 0.057, 0.008, 0.025, 0.003);
      return { upper, lower, foot };
    };
    this.legL = leg(1);
    this.legR = leg(-1);
    this.phase = 0;
    this.walk = 0; this.run = 0; this.climb = 0;
    this.t = 0;
  }

  /** Distance-driven gait with planted stance, a lifted swing, and stair clearance. */
  animate(dt, speed, { running = false, climbing = 0 } = {}) {
    this.t += dt;
    const motion = THREE.MathUtils.smoothstep(speed, 0.04, 0.68);
    const jog = running ? 1 : THREE.MathUtils.smoothstep(speed, 2.3, 3.9) * 0.42;
    this.walk += (motion - this.walk) * damp(10, dt);
    this.run += (jog * motion * (1 - climbing) - this.run) * damp(6, dt);
    this.climb += (climbing * motion - this.climb) * damp(9, dt);
    const stride = THREE.MathUtils.lerp(1.46 + this.run * 0.94, 0.95, this.climb);
    this.phase = THREE.MathUtils.euclideanModulo(this.phase + speed * dt / stride, 1);
    const wave = this.phase * Math.PI * 2;
    const idle = 1 - this.walk;
    const breath = Math.sin(this.t * 2.0) * 0.013 * idle;
    const weightShift = Math.cos(wave) * this.walk;
    this.body.position.x = weightShift * 0.024;
    this.body.position.y = this.walk * (-0.064 + (1 - Math.cos(wave * 2)) * (0.012 + this.run * 0.014));
    this.hips.rotation.y = weightShift * 0.095;
    this.hips.rotation.z = weightShift * 0.024;

    const stance = THREE.MathUtils.lerp(0.65, 0.48, this.run);
    const reach = THREE.MathUtils.lerp(0.34 + this.run * 0.12, 0.24, this.climb);
    const stepHeight = 0.085 + this.run * 0.16 + this.climb * 0.16;
    const poseLeg = (leg, offset) => {
      const cycle = (this.phase + offset) % 1;
      const swing = cycle >= stance;
      const swingPhase = swing ? (cycle - stance) / (1 - stance) : 0;
      const strideProgress = swing ? -Math.cos(swingPhase * Math.PI) : 1 - 2 * cycle / stance;
      const dz = strideProgress * reach * this.walk;
      const lift = Math.pow(Math.sin(swingPhase * Math.PI), 1.25) * stepHeight * this.walk;
      const bone = Math.abs(leg.lower.position.y);
      const ground = this.hips.position.y + this.body.position.y - 0.066;
      const down = Math.max(0.24, ground - lift);
      const extension = Math.min(bone * 2 - 0.001, Math.hypot(down, dz));
      const bend = Math.acos(extension / (2 * bone));
      leg.upper.rotation.x = Math.atan2(-dz, down) - bend;
      leg.lower.rotation.x = bend * 2;
      if (leg.foot) {
        const toe = swing ? Math.sin(swingPhase * Math.PI * 2) * 0.19
          : -THREE.MathUtils.smoothstep(cycle, stance * 0.76, stance) * 0.19;
        leg.foot.rotation.x = toe * this.walk - leg.upper.rotation.x - leg.lower.rotation.x;
      }
    };
    poseLeg(this.legL, 0);
    poseLeg(this.legR, 0.5);

    const whip = -Math.cos(wave) * (0.27 + this.run * 0.27) * this.walk;
    this.armL.upper.rotation.x = whip + breath;
    this.armR.upper.rotation.x = -whip + breath;
    this.armL.upper.rotation.z = 0.09 + idle * 0.045;
    this.armR.upper.rotation.z = -0.1 - idle * 0.045;
    const elbows = -0.14 - this.walk * (0.13 + this.run * 0.66 + this.climb * 0.12);
    this.armL.lower.rotation.x = elbows * 0.95;
    this.armR.lower.rotation.x = elbows;
    this.torso.rotation.x = this.walk * 0.037 + this.run * 0.15 + this.climb * 0.16;
    this.torso.rotation.y = -weightShift * 0.14;
    this.torso.rotation.z = -weightShift * 0.035;
    this.neck.rotation.y = Math.sin(this.t * 0.55) * 0.16 * idle;
    this.neck.rotation.x = -this.torso.rotation.x * 0.57 + breath;
  }
}
