// ============================================================================
// assets/stage/boot.js — 粒子舞台启动器
// 职责：
//   1. 能力探测：主题是否为 frost、WebGL2、Save-Data、视口宽度、CPU 核数。
//   2. 选档（high / mid / low）并写 <html data-stage="...">，由 CSS 决定显隐。
//   3. 生命周期：themechange / resize / visibilitychange 时重新评估。
//   4. 降档：scene.js 的帧时间看门狗连续两个窗口低于 48fps 时回调 onDegrade，
//      这里负责销毁并重建低一档；low 仍不达标则彻底回落到 SVG 场景。
// 调试：地址栏加 ?stage=perf 显示实时面板，?stage=off 强制关闭，
//       ?stage=force 跳过能力检测与看门狗（仅用于本地预览）。
// ============================================================================

const ROOT = document.documentElement;
const MODE = new URLSearchParams(location.search).get("stage"); // null|off|force|perf

import { nextQuality } from "./quality.js";

const state = {
  quality: "low",
  reason: "init",
  ready: false
};

let stage = null;      // scene.js 返回的控制器
let booting = false;
let activeQuality = null;
let lastStats = null;
let panel = null;

function cores() {
  return navigator.hardwareConcurrency || 8;
}

function saveDataOn() {
  return !!(navigator.connection && navigator.connection.saveData);
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

let webgl2 = null;
function hasWebGL2() {
  if (webgl2 !== null) return webgl2;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2", { failIfMajorPerformanceCaveat: false });
    webgl2 = !!gl;
    if (gl) {
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    }
  } catch (e) {
    webgl2 = false;
  }
  return webgl2;
}

function pickQuality() {
  const w = window.innerWidth;
  if (saveDataOn() || w < 1024 || cores() <= 4) return "low";
  if (w < 1440 || cores() <= 8) return "mid";
  return "high";
}

function setStage(value) {
  ROOT.setAttribute("data-stage", value);
}

// 评估当前环境，决定舞台是否启用
function evaluate() {
  const frost = ROOT.getAttribute("data-theme") === "frost";

  if (MODE === "off" || !frost) {
    state.reason = MODE === "off" ? "forced-off" : "theme";
    if (stage) stage.pause();
    setStage("off");
    return;
  }

  if (MODE !== "force") {
    if (!hasWebGL2()) {
      state.reason = "no-webgl2";
      setStage("off");
      return;
    }
    if (saveDataOn()) {
      state.reason = "save-data";
      setStage("off");
      return;
    }
    if (window.innerWidth < 1024) {
      state.reason = "viewport";
      setStage("off");
      return;
    }
  }

  state.quality = MODE === "force" ? "high" : pickQuality();
  state.reason = "ok";
  if (state.ready && stage) {
    // 视口变化可能让档位变化：档位不同就重建，否则直接恢复
    if (activeQuality !== state.quality) {
      teardown();
      setStage("boot");
      bootScene();
      return;
    }
    stage.resume();
    setStage("on");
    return;
  }
  setStage("boot");
  bootScene();
}

// 懒加载场景：首帧渲染完成后 scene.js 会把 data-stage 置为 on
function bootScene() {
  if (booting || state.ready) return;
  const canvas = document.querySelector(".winter-stage__canvas");
  if (!canvas) {
    state.reason = "no-canvas";
    setStage("off");
    return;
  }
  booting = true;
  activeQuality = state.quality;
  import("./scene.js")
    .then(function (mod) {
      return mod.start(canvas, state.quality, {
        onStats: function (s) { lastStats = s; },
        onDegrade: degrade
      });
    })
    .then(function (ctrl) {
      stage = ctrl;
      state.ready = true;
      booting = false;
    })
    .catch(function (err) {
      booting = false;
      state.reason = "error";
      setStage("off");
      if (window.console) console.warn("[stage] 启动失败，回落 SVG 场景：", err);
    });
}

// 降档：销毁当前舞台，按低一档重建；low 也不达标则回落到 SVG 场景
function degrade(name) {
  if (MODE === "force") return;
  const next = nextQuality(name);
  teardown();
  if (!next) {
    state.reason = "perf";
    state.quality = "off";
    setStage("off");
    return;
  }
  state.quality = next;
  state.reason = "degraded";
  bootScene();
}

function teardown() {
  if (stage) {
    try { stage.dispose(); } catch (e) { /* 忽略销毁期异常 */ }
    stage = null;
  }
  state.ready = false;
  activeQuality = null;
}

function report() {
  if (MODE !== "perf") return;
  console.table({
    stage: ROOT.getAttribute("data-stage"),
    quality: state.quality,
    reason: state.reason,
    webgl2: hasWebGL2(),
    saveData: saveDataOn(),
    cores: cores(),
    viewport: window.innerWidth + "x" + window.innerHeight,
    dpr: window.devicePixelRatio,
    reducedMotion: reducedMotion()
  });
}

function init() {
  evaluate();
  report();
  if (MODE === "perf") ensurePanel();
}

// ---- ?stage=perf 实时面板 ----
function ensurePanel() {
  if (panel) return;
  panel = document.createElement("div");
  panel.className = "stage-perf";
  document.body.appendChild(panel);
  window.setInterval(renderPanel, 500);
  renderPanel();
}

function renderPanel() {
  if (!panel) return;
  const s = lastStats || {};
  const lines = [
    "stage   " + ROOT.getAttribute("data-stage") + "  (" + state.reason + ")",
    "quality " + (activeQuality || state.quality),
    "fps     " + (s.fps ? s.fps.toFixed(1) : "—") + "   frame " + (s.frameMs ? s.frameMs.toFixed(1) + "ms" : "—"),
    "size    " + (s.width || 0) + "×" + (s.height || 0) + "  dpr " + (s.dpr || window.devicePixelRatio),
    "points  " + (s.particles || 0) + "  programs " + (s.programs || 0),
    "caps    webgl2 " + hasWebGL2() + "  saveData " + saveDataOn() + "  cores " + cores()
  ];
  panel.textContent = lines.join("\n");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}

// 主题切换：进入 frost 时重新评估，离开时立即关闭舞台
document.addEventListener("themechange", function () {
  evaluate();
  report();
  renderPanel();
});

// 视口变化：会改变档位与是否可用，200ms 防抖
let resizeTimer = 0;
window.addEventListener("resize", function () {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(function () {
    evaluate();
    report();
    renderPanel();
  }, 200);
});

export { state as stageState, hasWebGL2, pickQuality };
