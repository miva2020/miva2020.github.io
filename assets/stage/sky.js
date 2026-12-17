// ============================================================================
// assets/stage/sky.js — 背景星场 + 斜向流星
// 星场：稀疏冷白点 + 少量香槟金，逐点相位呼吸，避免整片同步闪烁。
// 流星：少量 PlaneGeometry 拖尾（着色器画锥形淡出），随机 4–9 秒一颗，
//       从左上方斜向右下掠过，落在树后（z 远），与树体互不遮挡。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";

const STAR_VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (26.0 / max(0.001, -mv.z));
    vColor = aColor;
    // 基频 + 二倍频，像真实大气抖动
    float tw = 0.62 + 0.38 * sin(uTime * (0.7 + aPhase * 1.6) + aPhase * 6.283);
    tw *= 0.85 + 0.15 * sin(uTime * 2.3 + aPhase * 12.0);
    vAlpha = aAlpha * tw;
  }
`;

const STAR_FRAG = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.0, d);
    a = pow(a, 2.2);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

const METEOR_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// uProgress：0 刚出现 → 1 消失；uv.x 0 尾 1 头
const METEOR_FRAG = `
  uniform float uAlpha;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    float x = clamp(vUv.x, 0.0, 1.0);
    float y = abs(vUv.y - 0.5) * 2.0;

    // 头宽尾尖
    float w = 0.045 + 0.30 * pow(x, 2.4);
    float band = 1.0 - smoothstep(w * 0.25, w, y);
    band *= band;

    // 尾巴指数衰减 + 头部热点
    float tail = pow(x, 2.6);
    float head = pow(x, 22.0) * 0.9;

    // 冷白 → 香槟金
    vec3 headC = vec3(1.0, 0.985, 0.94);
    vec3 tailC = vec3(1.0, 0.86, 0.62);
    vec3 c = mix(tailC, headC, clamp(head * 1.6 + x * 0.35, 0.0, 1.0));

    float a = (tail * 0.85 + head) * band * uAlpha;
    // 每颗流星亮度略有差异
    a *= 0.7 + uSeed * 0.6;
    gl_FragColor = vec4(c * a, a);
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

function buildStars(count, pixelRatio) {
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const alpha = new Float32Array(count);
  const phase = new Float32Array(count);
  const color = new Float32Array(count * 3);
  const r = rng(880122);
  const c = new THREE.Color();
  const COLD = new THREE.Color("#CFE3DC");
  const GOLD = new THREE.Color("#E3C98D");

  for (let i = 0; i < count; i++) {
    pos[i * 3] = (r() * 2 - 1) * 34;
    pos[i * 3 + 1] = 0.6 + r() * 15.4;
    pos[i * 3 + 2] = -22 - r() * 20;

    size[i] = 0.55 + Math.pow(r(), 2.2) * 2.4;
    alpha[i] = 0.18 + Math.pow(r(), 1.6) * 0.62;
    phase[i] = r();

    // 大多数冷白，约两成偏金，呼应香槟主色
    if (r() < 0.22) c.copy(GOLD).lerp(new THREE.Color("#FFF3DA"), r() * 0.5);
    else c.copy(COLD);
    c.multiplyScalar(0.85 + r() * 0.4);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio } },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -2;
  return points;
}

// 单颗流星：一条被压扁的平面，头在前、尾在后
function createMeteor(seed) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uSeed: { value: seed } },
    vertexShader: METEOR_VERT,
    fragmentShader: METEOR_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.position.z = -24 - seed * 8;

  return {
    mesh,
    active: false,
    nextAt: 0,
    t0: 0,
    dur: 1,
    speed: 30,
    angle: -0.32,
    length: 8,
    startX: 0,
    startY: 0,
    mat
  };
}

export function createSky(profile, pixelRatio) {
  const group = new THREE.Group();
  const stars = buildStars(profile.stars, pixelRatio);
  group.add(stars);

  const meteors = [];
  const r = rng(20260101);
  for (let i = 0; i < profile.meteors; i++) {
    const m = createMeteor(i / Math.max(1, profile.meteors - 1));
    // 错峰，避免同一帧全部出现
    m.nextAt = 1.2 + i * 2.6 + r() * 1.8;
    group.add(m.mesh);
    meteors.push(m);
  }

  function launch(m, now) {
    m.active = true;
    m.mesh.visible = true;
    m.t0 = now;
    m.dur = 1.05 + r() * 0.65;
    m.speed = 26 + r() * 16;
    m.angle = -0.36 + r() * 0.14;
    m.length = 6.5 + r() * 4.5;
    m.startX = -6 - r() * 16;
    m.startY = 7.5 + r() * 5.0;

    m.mesh.rotation.z = m.angle;
    m.mesh.scale.set(m.length, m.length * 0.075, 1);
    m.mesh.position.x = m.startX;
    m.mesh.position.y = m.startY;
  }

  function update(t) {
    stars.material.uniforms.uTime.value = t;

    for (const m of meteors) {
      if (!m.active) {
        if (t >= m.nextAt) launch(m, t);
        continue;
      }
      const p = (t - m.t0) / m.dur;
      if (p >= 1) {
        m.active = false;
        m.mesh.visible = false;
        m.mat.uniforms.uAlpha.value = 0;
        m.nextAt = t + 4 + r() * 5.5;
        continue;
      }
      const dist = m.speed * (t - m.t0);
      m.mesh.position.x = m.startX + Math.cos(m.angle) * dist;
      m.mesh.position.y = m.startY + Math.sin(m.angle) * dist;

      // 出现快、消失慢的包络
      const fadeIn = Math.min(1, p / 0.12);
      const fadeOut = 1 - Math.pow(Math.max(0, (p - 0.55) / 0.45), 1.6);
      m.mat.uniforms.uAlpha.value = Math.max(0, fadeIn * fadeOut) * 0.95;
    }
  }

  return { group, update };
}
