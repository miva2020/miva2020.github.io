// ============================================================================
// assets/stage/tree.js — 粒子圣诞树：螺旋光带骨架 + 锥体体积金尘 + 四芒星
// 形态参考：无针叶、无彩球，只有沿锥面上升的对数螺旋光带和包裹它的金尘。
// 实现：三组 THREE.Points（加法混合 + 自写软圆 sprite shader）+ 一个 Sprite 星芒。
// 所有随机数用固定种子生成，保证每次刷新构图一致、截图可比。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";

// 树体尺寸（世界单位）
const HEIGHT = 6.4;
const BASE_RADIUS = 2.15;
const TURNS = 7;

// 冷白 → 香槟金的竖直渐变，对应「顶部冷、底部暖」
const COLOR_TOP = new THREE.Color("#DCEFE6");
const COLOR_MID = new THREE.Color("#E9D5A1");
const COLOR_BASE = new THREE.Color("#C9A45C");

// mulberry32：确定性随机
function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 近似高斯：三次均匀分布求和
function gauss(r) {
  return (r() + r() + r()) / 1.5 - 1;
}

const VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uScale;
  uniform vec3 uPointer;
  uniform float uPointerStrength;
  uniform float uPointerRadius;
  varying vec3 vColor;
  varying float vAlpha;

  // 指针力场：靠近光标的粒子被推开并带一点切向旋流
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
    vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
    wp += pointerOffset(wp);
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * uScale * (22.0 / max(0.001, -mv.z));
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
    a = pow(a, 1.7);
    gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
  }
`;

function pointMaterial(pixelRatio, pointerU) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({
      uPixelRatio: { value: pixelRatio },
      uScale: { value: 1 }
    }, pointerU),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending
  });
}

// 竖直方向的冷 → 暖过渡
function colorAt(t, out) {
  if (t > 0.5) {
    out.copy(COLOR_BASE).lerp(COLOR_MID, (t - 0.5) * 2);
  } else {
    out.copy(COLOR_MID).lerp(COLOR_TOP, 1 - t * 2);
  }
  return out;
}

// 锥体半径：上窄下宽
function radiusAt(t) {
  return 0.05 + BASE_RADIUS * Math.pow(1 - t, 1.15);
}

// ---- 螺旋光带 ----
function buildRibbons(count, pixelRatio, pointerU) {
  const strands = [
    { share: 0.5, width: 0.115, phase: 0.0, turns: TURNS, radius: 1.0, size: 1.0 },
    { share: 0.25, width: 0.062, phase: 2.15, turns: TURNS + 0.6, radius: 0.94, size: 0.85 },
    { share: 0.25, width: 0.062, phase: 4.25, turns: TURNS - 0.55, radius: 1.05, size: 0.85 }
  ];

  const total = count;
  const pos = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const alpha = new Float32Array(total);
  const color = new Float32Array(total * 3);

  const r = rng(20241225);
  const c = new THREE.Color();
  let i = 0;
  let base = 0;

  for (const s of strands) {
    const n = Math.floor(total * s.share);
    for (let k = 0; k < n && i < total; k++, i++) {
      // t 偏上密下疏一点，光带上升到顶部更收束
      const t = Math.pow(r(), 0.92);
      const y = t * HEIGHT;
      const rad = radiusAt(t) * s.radius;
      const angle = t * s.turns * Math.PI * 2 + s.phase;
      // 沿径向抖动，形成“手绘光带”的厚度
      const jitterR = gauss(r) * s.width;
      const rr = rad + jitterR;
      pos[i * 3] = Math.cos(angle) * rr;
      pos[i * 3 + 1] = y + gauss(r) * 0.012;
      pos[i * 3 + 2] = Math.sin(angle) * rr;

      const edge = 1 - Math.min(1, Math.abs(jitterR) / (s.width * 1.6));
      size[i] = (0.85 + r() * 1.25) * s.size;
      alpha[i] = (0.26 + 0.50 * edge) * (0.65 + r() * 0.45);
      colorAt(t, c);
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
      base = i;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos.slice(0, (base + 1) * 3), 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size.slice(0, base + 1), 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha.slice(0, base + 1), 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color.slice(0, (base + 1) * 3), 3));

  const points = new THREE.Points(geo, pointMaterial(pixelRatio, pointerU));
  points.frustumCulled = false;
  return points;
}

// ---- 锥体体积金尘 ----
function buildDust(count, pixelRatio, pointerU) {
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const alpha = new Float32Array(count);
  const color = new Float32Array(count * 3);
  const r = rng(771225);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const t = Math.pow(r(), 0.8);
    const y = t * HEIGHT;
    // 密度向轴心递增：开方让更多点靠近中心
    const rr = Math.pow(r(), 0.55) * radiusAt(t) * 0.96;
    const a = r() * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * rr;
    pos[i * 3 + 1] = y + gauss(r) * 0.03;
    pos[i * 3 + 2] = Math.sin(a) * rr;

    size[i] = 1.8 + r() * 2.1;
    alpha[i] = 0.13 + r() * 0.32;
    colorAt(t, c).multiplyScalar(1.05 + r() * 0.45);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));

  const points = new THREE.Points(geo, pointMaterial(pixelRatio, pointerU));
  points.frustumCulled = false;
  return points;
}

// ---- 树顶四芒星（运行时用 2D canvas 生成贴图，不引入外部图片）----
function starTexture() {
  const s = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const ctx = cv.getContext("2d");
  const cx = s / 2;

  const glow = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  glow.addColorStop(0, "rgba(255,250,235,0.85)");
  glow.addColorStop(0.16, "rgba(233,213,161,0.45)");
  glow.addColorStop(0.45, "rgba(201,164,92,0.16)");
  glow.addColorStop(1, "rgba(201,164,92,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s, s);

  // 四道芒：长短交替
  function spike(angle, len, width) {
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, "rgba(255,252,240,0.95)");
    g.addColorStop(0.35, "rgba(233,213,161,0.45)");
    g.addColorStop(1, "rgba(201,164,92,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, -width);
    ctx.lineTo(len, width);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  spike(0, cx * 0.98, 2.0);
  spike(Math.PI, cx * 0.98, 2.0);
  spike(Math.PI / 2, cx * 0.52, 1.5);
  spike(-Math.PI / 2, cx * 0.52, 1.5);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTree(profile, pixelRatio, pointerU) {
  const group = new THREE.Group();

  const ribbons = buildRibbons(profile.ribbon, pixelRatio, pointerU);
  const dust = buildDust(profile.dust, pixelRatio, pointerU);
  group.add(ribbons, dust);

  const star = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starTexture(),
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  star.position.set(0, HEIGHT + 0.18, 0);
  star.scale.setScalar(2.6 * profile.starSize);
  group.add(star);

  return {
    group,
    // 树整体自转 + 星芒呼吸（第 4 步后处理会进一步放大高光）
    update(t) {
      ribbons.rotation.y = t * profile.rotate;
      dust.rotation.y = -t * profile.rotate * 0.45;
      star.scale.setScalar((2.6 + Math.sin(t * 1.4) * 0.06) * profile.starSize);
    }
  };
}
