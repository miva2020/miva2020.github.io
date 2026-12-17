// ============================================================================
// assets/stage/scene.js — 舞台场景装配与渲染循环
// 职责：创建渲染器 / 相机 / 场景，装配树体，处理尺寸与可见性，
//       首帧渲染后把 <html data-stage="on">，失败则交给 boot 回落 SVG 场景。
// 说明：本步只有树体骨架；星系盘、星场、流星在后续步骤接入，后处理在第 4 步。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";
import { createTree } from "./tree.js";
import { getProfile } from "./quality.js";

const BG = 0x060607;

export function start(canvas, qualityName) {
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
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
  camera.position.set(0, 1.55, 14.2);
  camera.lookAt(0, 1.4, 0);

  const tree = createTree(profile, Math.min(window.devicePixelRatio || 1, profile.dpr));
  tree.group.position.set(3.05, 0, 0);
  tree.group.scale.setScalar(0.72);
  scene.add(tree.group);

  let running = false;
  let rafId = 0;
  let clock = new THREE.Clock();
  let elapsed = 0;

  function size() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dpr));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function firstFrame() {
    tree.update(0);
    renderer.render(scene, camera);
    document.documentElement.setAttribute("data-stage", "on");
  }

  function frame() {
    if (!running) return;
    const dt = clock.getDelta();
    elapsed += dt;
    tree.update(elapsed);
    renderer.render(scene, camera);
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
    tree.group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    renderer.dispose();
  }

  return { pause, resume, dispose, resize: size };
}
