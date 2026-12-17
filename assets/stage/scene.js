// ============================================================================
// assets/stage/scene.js — 舞台场景装配与渲染循环
// 职责：创建渲染器 / 相机 / 场景，装配树体、星系盘、星场与流星，
//       处理尺寸与可见性，首帧渲染后把 <html data-stage="on">，
//       失败则交给 boot 回落 SVG 场景。
// 说明：后处理见 post.js，指针力场 / 点击迸散 / 静止烟花见 interact.js。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";
import { createTree } from "./tree.js";
import { createGalaxy } from "./galaxy.js";
import { createSky } from "./sky.js";
import { createInteraction } from "./interact.js";
import { createPost } from "./post.js";
import { getProfile, particleCount } from "./quality.js";

const BG = 0x060607;

export function start(canvas, qualityName, hooks) {
  const cb = hooks || {};
  const profile = getProfile(qualityName);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    stencil: false,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(BG, 1);
  // HDR 交给 post.js 统一 tonemap，这里保持线性
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
  camera.position.set(0, 2.1, 14.2);
  camera.lookAt(0, 1.95, 0);

  const dpr = Math.min(window.devicePixelRatio || 1, profile.dpr);

  // 三个材质共用同一组指针 uniform，交互模块只改这里
  const pointerU = {
    uPointer: { value: new THREE.Vector3(0, 2.6, 0) },
    uPointerStrength: { value: 0 },
    uPointerRadius: { value: 2.7 }
  };

  const tree = createTree(profile, dpr, pointerU);
  tree.group.position.set(3.32, 0, 0);
  tree.group.scale.setScalar(0.83);
  scene.add(tree.group);

  const galaxy = createGalaxy(profile, dpr, pointerU);
  scene.add(galaxy.group);

  const sky = createSky(profile, dpr);
  scene.add(sky.group);

  const interaction = createInteraction({
    canvas: canvas,
    camera: camera,
    pointerU: pointerU,
    profile: profile,
    reduced: reduced,
    pixelRatio: dpr
  });
  scene.add(interaction.group);

  let starSprite = null;
  tree.group.traverse(function (o) { if (o.isSprite) starSprite = o; });
  const post = createPost(renderer, scene, camera, profile);
  const starUv = new THREE.Vector2(0.72, 0.12);
  const tmpV = new THREE.Vector3();

  let running = false;
  let rafId = 0;
  let clock = new THREE.Clock();
  let elapsed = 0;

  function size() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, profile.dpr);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.setSize(Math.round(w * ratio), Math.round(h * ratio));
  }

  // 树顶星投影到屏幕 UV，供体积光使用
  function updateStarUv() {
    if (!starSprite) return;
    starSprite.getWorldPosition(tmpV);
    tmpV.project(camera);
    starUv.set(tmpV.x * 0.5 + 0.5, tmpV.y * 0.5 + 0.5);
  }

  function firstFrame() {
    tree.update(0);
    galaxy.update(0);
    sky.update(0);
    interaction.update(0, 0);
    updateStarUv();
    post.render(starUv, 0);
    document.documentElement.setAttribute("data-stage", "on");
    if (cb.onStats) {
      cb.onStats({
        fps: 0,
        frameMs: 0,
        quality: qualityName,
        particles: particleCount(profile),
        programs: renderer.info.programs.length,
        dpr: Math.min(window.devicePixelRatio || 1, profile.dpr),
        width: renderer.domElement.width,
        height: renderer.domElement.height
      });
    }
  }

  // ---- 帧时间看门狗：连续两个 2 秒窗口低于 48fps 就请求降档 ----
  let wAcc = 0;
  let wFrames = 0;
  let wBad = 0;
  let wLife = 0;
  let sAcc = 0;
  let sFrames = 0;

  function perf(dt) {
    sAcc += dt;
    sFrames++;
    if (sAcc >= 0.5 && cb.onStats) {
      cb.onStats({
        fps: sFrames / sAcc,
        frameMs: (sAcc / sFrames) * 1000,
        quality: qualityName,
        particles: particleCount(profile),
        programs: renderer.info.programs.length,
        dpr: Math.min(window.devicePixelRatio || 1, profile.dpr),
        width: renderer.domElement.width,
        height: renderer.domElement.height
      });
      sAcc = 0;
      sFrames = 0;
    }

    if (!cb.onDegrade || reduced) return;
    wLife += dt;
    if (wLife < 4) return;   // 预热：跳过首帧编译与纹理上传
    wAcc += dt;
    wFrames++;
    if (wAcc < 2) return;
    const fps = wFrames / wAcc;
    wAcc = 0;
    wFrames = 0;
    if (fps < 48) {
      wBad++;
      if (wBad >= 2) {
        wBad = 0;
        cb.onDegrade(qualityName);
        pause();
        return;
      }
    } else {
      wBad = 0;
    }
  }

  function frame() {
    if (!running) return;
    const dt = clock.getDelta();
    elapsed += dt;
    if (dt > 0 && dt < 2) perf(dt);
    tree.update(elapsed);
    galaxy.update(elapsed);
    sky.update(elapsed);
    interaction.update(elapsed, dt);
    updateStarUv();
    post.render(starUv, 0);
    rafId = window.requestAnimationFrame(frame);
  }

  function resume() {
    if (running || reduced) return;
    running = true;
    clock = new THREE.Clock();
    rafId = window.requestAnimationFrame(frame);
  }

  function pause() {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  size();
  firstFrame();

  if (reduced) {
    return { pause, resume: function () {}, dispose, resize: size };
  }

  resume();

  // 可见性：页面隐藏或舞台滚出视口时停循环
  const onVisibility = function () {
    if (document.hidden) pause();
    else resume();
  };
  document.addEventListener("visibilitychange", onVisibility);

  let inView = true;
  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver(
      function (entries) {
        inView = entries[0].isIntersecting;
        if (inView && !document.hidden) resume();
        else pause();
      },
      { threshold: 0.01 }
    );
    io.observe(canvas);
  }

  let resizeTimer = 0;
  const onResize = function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      size();
      if (reduced) firstFrame();
    }, 150);
  };
  window.addEventListener("resize", onResize);

  function dispose() {
    pause();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("resize", onResize);
    if (io) io.disconnect();
    scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    interaction.dispose();
    post.dispose();
    renderer.dispose();
  }

  return { pause, resume, dispose, resize: size };
}
