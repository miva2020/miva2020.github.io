// ============================================================================
// assets/js/snow.js — 冬季限定雪效（仅 frost 主题运行）
// 作用：
//   1. 只在 data-theme="frost" 时启动；其他主题不创建循环、不注册移动监听。
//   2. 单个 canvas + 单个 requestAnimationFrame，绘制数量受限的雪点。
//   3. 页面隐藏时停止；prefers-reduced-motion 时不启动。
//   4. 移动端降低密度；DPR 上限 2，避免高分屏 3 倍填充。
// 依赖：.snow-canvas（_layouts/default.html）、--snow（theme-frost.scss）。
// 原生 JS，无第三方动画库。
// ============================================================================

(function () {
  "use strict";

  var layer = null;              // .snow-canvas
  var ctx = null;
  var W = 0;
  var H = 0;
  var particles = [];
  var rafId = 0;
  var snowColor = "rgba(255, 255, 255, 0.72)";
  var resizeTimer = 0;
  var reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // 密度：桌面 48 / 平板 28 / 手机 16（硬上限 60）
  var COUNT = { desktop: 48, tablet: 28, mobile: 16 };
  var DPR_CAP = 2;

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function density() {
    if (W < 600) return COUNT.mobile;
    if (W < 900) return COUNT.tablet;
    return COUNT.desktop;
  }

  function isFrost() {
    return document.documentElement.getAttribute("data-theme") === "frost";
  }

  // 雪点颜色读自主题变量，主题里改色不需要动 JS
  function readColor() {
    var v = getComputedStyle(document.documentElement).getPropertyValue("--snow");
    return v ? v.trim() : snowColor;
  }

  // 播种：r 越大落得越快，用速度差制造纵深感，不做模糊与缩放
  function seed() {
    var n = density();
    particles.length = 0;
    for (var i = 0; i < n; i++) {
      var r = rand(0.8, 2.2);
      particles.push({
        x: rand(0, W),
        y: rand(0, H),
        r: r,
        alpha: rand(0.25, 0.55),
        vy: rand(0.15, 0.45) * (0.6 + r / 2.2),
        amp: rand(0.15, 0.45),
        phase: rand(0, Math.PI * 2)
      });
    }
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    W = window.innerWidth;
    H = window.innerHeight;
    layer.width = Math.round(W * dpr);
    layer.height = Math.round(H * dpr);
    // 坐标空间直接用 CSS 像素，避免每帧乘除 DPR
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }

  function frame(t) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = snowColor;
    var sec = t / 1000;

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.y += p.vy;
      if (p.y > H + 2) {
        p.y = -2;
        p.x = rand(0, W);
      }
      var x = p.x + Math.sin(sec * 0.6 + p.phase) * p.amp * 6;
      ctx.globalAlpha = p.alpha;
      ctx.beginPath();
      ctx.arc(x, p.y, p.r, 0, 6.2832);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (rafId || !ctx) return;
    snowColor = readColor();
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    // 切换主题时清一次，避免 300ms 颜色过渡里残留上一主题的雪点
    ctx.clearRect(0, 0, W, H);
  }

  // 唯一的启停入口：主题、可见性、减弱动效三个条件同时满足才运行
  function sync() {
    if (isFrost() && !document.hidden && !reduceQuery.matches) start();
    else stop();
  }

  function init() {
    layer = document.querySelector(".snow-canvas");
    if (!layer) return;
    ctx = layer.getContext("2d");
    if (!ctx) return;

    resize();
    sync();

    // 尺寸变化：200ms 防抖后再重算画布与粒子数
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 200);
    });

    document.addEventListener("visibilitychange", sync);
    document.addEventListener("themechange", sync);

    // 系统「减少动态」偏好在运行中切换时立即停/启
    if (reduceQuery.addEventListener) {
      reduceQuery.addEventListener("change", sync);
    } else if (reduceQuery.addListener) {
      reduceQuery.addListener(sync);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
