// ============================================================================
// assets/stage/interact.js — 指针力场、点击迸散、静止烟花
// 设计原则：
//   1. 力场不靠 CPU：只更新 3 个 uniform（位置 / 强度 / 半径），位移在顶点着色器里算。
//   2. 迸散与烟花用固定粒子池：预生成方向 / 速度 / 尺寸，播放时只在 CPU 里按年龄
//      写回 position 与 aAlpha（单个池最多 220 点，成本可忽略），
//      着色器与树体保持同一条已验证的绘制路径。
//   3. 仅鼠标参与：touch 直接跳过，避免手指滑动被当成点击；落在链接 / 按钮上的点击不迸散。
//   4. 静止烟花只在指针 4 秒没动之后开始，点击后 3 秒内不触发，避免与用户操作打架。
//   5. prefers-reduced-motion 下完全不挂交互，只保留静态首帧。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";

const CLICK_COUNT = 220;
const FW_COUNT = 220;
const IDLE_BEFORE_FW = 4;   // 指针静止多久后允许烟花（秒）
const CLICK_SUPPRESS = 3;   // 点击后抑制烟花（秒）

const VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * uScale * (24.0 / max(0.001, -mv.z));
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
    a = pow(a, 1.9);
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

// 迸散形状：半球朝镜头（点击），整球（烟花）
function makeBurst(count, opts) {
  const r = rng(opts.seed);
  const dir = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  const base = new Float32Array(count);
  const pos = new Float32Array(count * 3);
  const alpha = new Float32Array(count);
  const color = new Float32Array(count * 3);

  const cA = new THREE.Color(opts.colorA);
  const cB = new THREE.Color(opts.colorB);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    let x, y, z;
    if (opts.shape === "hemisphere") {
      const a = r() * Math.PI * 2;
      const up = r();
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      x = Math.cos(a) * flat;
      y = up * 0.9 + 0.1;
      z = Math.sin(a) * flat;
    } else {
      const u = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const flat = Math.sqrt(Math.max(0, 1 - u * u));
      x = Math.cos(a) * flat;
      y = u * 0.85 + 0.15;
      z = Math.sin(a) * flat;
    }
    const len = Math.hypot(x, y, z) || 1;
    dir[i * 3] = x / len;
    dir[i * 3 + 1] = y / len;
    dir[i * 3 + 2] = z / len;

    speed[i] = opts.speedMin + r() * opts.speedSpan;
    size[i] = opts.sizeMin + r() * opts.sizeSpan;
    phase[i] = r();
    base[i] = 0.72 + r() * 0.28;

    // 颜色乘到 1 以上，让 bloom 阈值抓到迸散高光
    c.copy(cA).lerp(cB, r()).multiplyScalar(1.5 + r() * 0.6);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  // 基准尺寸要在生成之后再复制，否则全是 0（粒子会因点尺寸为 0 而不绘制）
  const size0 = size.slice();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: opts.pixelRatio }, uScale: { value: opts.sizeScale } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;

  const origin = new THREE.Vector3();
  let age = -1;

  return {
    points,
    active: false,
    fire: function (o) {
      origin.copy(o);
      age = 0;
      points.visible = true;
      this.active = true;
    },
    tick: function (dt) {
      if (!this.active) return;
      age += dt;
      const t = age / opts.life;
      if (t >= 1) {
        this.active = false;
        points.visible = false;
        age = -1;
        return;
      }
      const fade = Math.pow(1 - t, 1.7);
      const damp = 1 - t * 0.5;
      const ox = origin.x;
      const oy = origin.y;
      const oz = origin.z;
      const g = 0.5 * opts.gravity * age * age;
      for (let i = 0; i < count; i++) {
        const k = speed[i] * age;
        pos[i * 3] = ox + dir[i * 3] * k;
        pos[i * 3 + 1] = oy + dir[i * 3 + 1] * k - g;
        pos[i * 3 + 2] = oz + dir[i * 3 + 2] * k;
        // 闪烁 + 衰减；亮度乘 >1 让高光被 bloom 抓住
        alpha[i] = base[i] * fade * (0.62 + 0.38 * Math.sin(age * 17 + phase[i] * 6.283)) * (1.1 + 0.9 * (1 - t));
        size[i] = size0[i] * damp;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
    }
  };
}

export function createInteraction(opts) {
  const canvas = opts.canvas;
  const camera = opts.camera;
  const pointerU = opts.pointerU;
  const profile = opts.profile;
  const reduced = !!opts.reduced;
  const dpr = opts.pixelRatio;

  const group = new THREE.Group();

  const clickSlots = [
    makeBurst(CLICK_COUNT, {
      shape: "hemisphere", seed: 51225, life: 1.3, gravity: 3.2, pixelRatio: dpr, sizeScale: 1.2,
      speedMin: 2.4, speedSpan: 3.8, sizeMin: 2.2, sizeSpan: 3.6,
      colorA: "#FFF3DA", colorB: "#D8B877"
    }),
    makeBurst(CLICK_COUNT, {
      shape: "hemisphere", seed: 73311, life: 1.3, gravity: 3.2, pixelRatio: dpr, sizeScale: 1.2,
      speedMin: 2.4, speedSpan: 3.8, sizeMin: 2.2, sizeSpan: 3.6,
      colorA: "#E9F5EF", colorB: "#E9D5A1"
    })
  ];
  const fwSlots = [
    makeBurst(FW_COUNT, {
      shape: "sphere", seed: 90817, life: 2.8, gravity: 0.8, pixelRatio: dpr, sizeScale: 2.4,
      speedMin: 1.3, speedSpan: 2.0, sizeMin: 2.4, sizeSpan: 3.4,
      colorA: "#FFF3DA", colorB: "#D8B877"
    }),
    makeBurst(FW_COUNT, {
      shape: "sphere", seed: 66219, life: 2.8, gravity: 0.8, pixelRatio: dpr, sizeScale: 2.4,
      speedMin: 1.3, speedSpan: 2.0, sizeMin: 2.4, sizeSpan: 3.4,
      colorA: "#DCEFE6", colorB: "#E9D5A1"
    })
  ];
  clickSlots.forEach(function (s) { group.add(s.points); });
  fwSlots.forEach(function (s) { group.add(s.points); });

  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const skyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 10);
  const ndc = new THREE.Vector2();
  const hit = new THREE.Vector3();
  const fwOrigin = new THREE.Vector3();
  const target = new THREE.Vector3(0, 2.6, 0);
  const current = new THREE.Vector3(0, 2.6, 0);

  let strengthTarget = 0;
  let lastMove = 0;
  let lastClick = 0;
  let fwTimer = 3;
  let clickIdx = 0;
  let fwIdx = 0;
  let clockNow = 0;

  const stats = { clicks: 0, fireworks: 0, enabled: !reduced };

  // 烟花落点用屏幕坐标反推（z = -10 平面），保证任何宽高比都落在标题上方的暗空
  function fireworkOrigin(out) {
    ndc.set(-0.70 + Math.random() * 0.80, 0.60 + Math.random() * 0.16);
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(skyPlane, out)) out.set(0, 7, -10);
    return out;
  }

  function pointAt(ev) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.set(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    return hit;
  }

  function onMove(ev) {
    if (reduced) return;
    if (ev.pointerType === "touch") return;
    const p = pointAt(ev);
    if (!p) return;
    target.copy(p);
    strengthTarget = 1;
    lastMove = clockNow;
  }

  function onDown(ev) {
    if (reduced) return;
    if (ev.pointerType === "touch") return;
    if (ev.button !== 0) return;
    const el = ev.target;
    if (el && el.closest && el.closest("a, button, input, textarea, select, label")) return;
    const p = pointAt(ev);
    if (!p) return;
    clickSlots[clickIdx % clickSlots.length].fire(p);
    clickIdx++;
    stats.clicks++;
    lastMove = clockNow;
    lastClick = clockNow;
    strengthTarget = 1;
    target.copy(p);
  }

  function onLeave() {
    strengthTarget = 0;
  }

  const fwEnabled = profile.galaxy >= 24000; // low 档不放烟花，保帧率

  if (!reduced) {
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("blur", onLeave);
    document.addEventListener("mouseleave", onLeave);
  }

  function update(t, dt) {
    clockNow = t;
    pointerU.uPointer.value.copy(current);
    const k = Math.min(1, dt * 7);
    pointerU.uPointerStrength.value += (strengthTarget - pointerU.uPointerStrength.value) * k;
    current.lerp(target, Math.min(1, dt * 9));

    for (const s of clickSlots) s.tick(dt);
    for (const s of fwSlots) s.tick(dt);

    if (!fwEnabled || reduced || document.hidden) return;
    if (t - lastMove < IDLE_BEFORE_FW) return;
    if (t - lastClick < CLICK_SUPPRESS) return;

    fwTimer -= dt;
    if (fwTimer > 0) return;
    fwTimer = 8 + Math.random() * 5;
    fwSlots[fwIdx % fwSlots.length].fire(fireworkOrigin(fwOrigin));
    fwIdx++;
    stats.fireworks++;
  }

  function dispose() {
    if (!reduced) {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onLeave);
      document.removeEventListener("mouseleave", onLeave);
    }
    clickSlots.concat(fwSlots).forEach(function (s) {
      s.points.geometry.dispose();
      s.points.material.dispose();
    });
  }

  return { group, update, dispose, stats };
}
