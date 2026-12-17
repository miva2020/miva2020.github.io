// ============================================================================
// assets/stage/galaxy.js — 粒子星系盘（地景）
// 形态：同心椭圆环 + 双旋臂 + 弥散星尘，全部用 GPU 差速旋转（不占 CPU）。
// 实现：单组 THREE.Points，顶点着色器按 aRadius / aAngle / aSpeed 逐点旋转，
//       内圈角速度大、外圈小，形成星系剪切；加法混合交给后处理统一 bloom。
// 所有随机数用固定种子，保证构图可复现。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";

const RINGS = [2.7, 4.1, 5.7, 7.5, 9.7];
const MAX_R = 11.0;

const VERT = `
  attribute float aRadius;
  attribute float aAngle;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uPointer;
  uniform float uPointerStrength;
  uniform float uPointerRadius;
  varying vec3 vColor;
  varying float vAlpha;

  // 与树共用同一套指针力场，盘面靠近光标时会被推开
  vec3 pointerOffset(vec3 wp) {
    if (uPointerStrength <= 0.001) return vec3(0.0);
    vec3 d = wp - uPointer;
    float dist = length(d);
    float fall = 1.0 - smoothstep(0.0, uPointerRadius, dist);
    if (fall <= 0.001) return vec3(0.0);
    vec3 n = d / max(dist, 1e-4);
    vec3 tang = normalize(vec3(-n.z, 0.0, n.x) + vec3(1e-4));
    return (n * 0.55 + tang * 0.40) * fall * uPointerStrength;
  }

  void main() {
    float ang = aAngle + uTime * aSpeed;
    vec3 p = vec3(cos(ang) * aRadius, 0.0, sin(ang) * aRadius);
    vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
    wp += pointerOffset(wp);
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (24.0 / max(0.001, -mv.z));
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const FRAG = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.0, d);
    a = pow(a, 1.8);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r) {
  return (r() + r() + r()) / 1.5 - 1;
}

const COLD = new THREE.Color("#BFD8CC");
const GOLD = new THREE.Color("#D8B877");
const WARM = new THREE.Color("#E9D5A1");

// 内圈偏暖金、外圈偏冷青，像雪夜的星系
function ringColor(rf, out) {
  return out.copy(WARM).lerp(GOLD, Math.min(1, rf * 1.4)).lerp(COLD, Math.max(0, rf - 0.45) * 1.5);
}

export function createGalaxy(profile, pixelRatio, pointerU) {
  const total = profile.galaxy;
  // 环 / 旋臂 / 弥散 的配额
  const ringCount = Math.floor(total * 0.34);
  const armCount = Math.floor(total * 0.40);
  const hazeCount = total - ringCount - armCount;

  const radius = new Float32Array(total);
  const angle = new Float32Array(total);
  const speed = new Float32Array(total);
  const size = new Float32Array(total);
  const alpha = new Float32Array(total);
  const color = new Float32Array(total * 3);

  const r = rng(20251224);
  const c = new THREE.Color();
  let i = 0;

  // ---- 同心环：细、亮、有断续缺口 ----
  const perRing = Math.floor(ringCount / RINGS.length);
  for (let idx = 0; idx < RINGS.length; idx++) {
    const baseR = RINGS[idx];
    const rf = baseR / MAX_R;
    const band = 0.14 + r() * 0.28;
    // 每个环随机断成几段，避免“完美同心圆”的机械感
    const gaps = 2 + Math.floor(r() * 3);
    for (let j = 0; j < perRing && i < total; j++, i++) {
      const a = r() * Math.PI * 2;
      // 缺口：落在缺口区间内的点丢弃感 → 用 alpha 压暗
      const gapTerm = 0.55 + 0.45 * Math.abs(Math.sin(a * gaps * 0.5 + idx));
      radius[i] = baseR + gauss(r) * band;
      angle[i] = a;
      speed[i] = -0.085 / (0.55 + radius[i] * 0.22);
      size[i] = 0.9 + r() * 1.5;
      alpha[i] = (0.15 + r() * 0.26) * gapTerm * (0.7 + rf * 0.6);
      ringColor(rf, c).multiplyScalar(1.0 + r() * 0.35);
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
    }
  }

  // ---- 双旋臂：对数螺旋，两条相隔 180° ----
  const arms = 2;
  for (let k = 0; i < total && k < armCount; k++, i++) {
    const t = Math.pow(r(), 0.72);
    const arm = k % arms;
    const rr = 1.35 + t * (MAX_R - 1.6);
    const spread = (1 - t) * 0.55 + 0.12; // 越靠外越窄，形成收束的臂
    const ang = arm * Math.PI + t * Math.PI * 2 * 1.15 + gauss(r) * spread;
    radius[i] = rr + gauss(r) * 0.18;
    angle[i] = ang;
    speed[i] = -0.085 / (0.55 + radius[i] * 0.22);
    size[i] = 1.0 + r() * 1.9;
    alpha[i] = 0.15 + Math.pow(t, 0.7) * 0.30;
    c.copy(GOLD).lerp(WARM, r() * 0.6).multiplyScalar(0.95 + r() * 0.5);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  // ---- 弥散星尘：填满盘面，压住“只有线条”的空洞 ----
  for (; i < total; i++) {
    const rr = Math.sqrt(r()) * MAX_R * 0.98;
    radius[i] = rr;
    angle[i] = r() * Math.PI * 2;
    speed[i] = -0.085 / (0.55 + rr * 0.22);
    size[i] = 1.2 + r() * 2.4;
    alpha[i] = 0.10 + r() * 0.20;
    ringColor(rr / MAX_R, c).multiplyScalar(0.7 + r() * 0.5);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  // Three 需要 position 属性才会提交 draw call（坐标由着色器按半径/角度算出）
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(total * 3), 3));
  geo.setAttribute("aRadius", new THREE.BufferAttribute(radius, 1));
  geo.setAttribute("aAngle", new THREE.BufferAttribute(angle, 1));
  geo.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: Object.assign({
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio }
    }, pointerU),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  const group = new THREE.Group();
  group.add(points);
  // 抬高 + 前倾：画布底部 50% 之后开始淡出，抬高后环带正好落在树脚与统计条之间
  group.rotation.x = 0.16;
  group.position.set(2.4, 0.34, -1.9);

  return {
    group,
    update(t) {
      mat.uniforms.uTime.value = t;
    }
  };
}
