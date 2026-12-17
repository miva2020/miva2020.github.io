// ============================================================================
// assets/stage/boot.js — 粒子舞台启动器
// 职责：
//   1. 能力探测：主题是否为 frost、WebGL2、Save-Data、视口宽度、CPU 核数。
//   2. 选档（high / mid / low）并写 <html data-stage="...">，由 CSS 决定显隐。
//   3. 生命周期：themechange / resize / visibilitychange 时重新评估。
// 说明：第 1 步只做探测与标记，真正加载场景在第 2 步接入（见 scene.js）。
// 调试：地址栏加 ?stage=perf 会打印能力与档位，?stage=off 强制关闭，
//       ?stage=force 跳过能力检测（仅用于本地预览）。
// ============================================================================

const ROOT = document.documentElement;
const MODE = new URLSearchParams(location.search).get("stage"); // null|off|force|perf

const state = {
  quality: "low",
  reason: "init",
  ready: false
};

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
  setStage("boot");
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
});

// 视口变化：会改变档位与是否可用，200ms 防抖
let resizeTimer = 0;
window.addEventListener("resize", function () {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(function () {
    evaluate();
    report();
  }, 200);
});

export { state as stageState, hasWebGL2, pickQuality };
