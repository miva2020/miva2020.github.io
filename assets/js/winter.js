// ============================================================================
// assets/js/winter.js — 冬季限定雪效与光标特效（仅 frost 主题运行）
// 作用：
//   1. 只在 data-theme="frost" 时启动；其他主题不创建循环、不注册移动监听。
//   2. 单个 canvas + 单个 requestAnimationFrame，绘制数量受限的雪点。
//   3. 页面隐藏时停止；prefers-reduced-motion 时不启动。
//   4. 移动端降低密度；DPR 上限 2，避免高分屏 3 倍填充。
// 依赖：.snow-canvas（_layouts/default.html）、--snow / --spark-*（theme-frost.scss）。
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
  var goldColor = "#E3C07A";
  var resizeTimer = 0;
  var reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // 交互状态：指针归一化坐标（-1..1，缓动跟随）与短命光点
  var pointer = { x: 0, y: 0, tx: 0, ty: 0, visible: false, movedAt: 0, lastX: 0, lastY: 0, rawX: 0, rawY: 0 };
  var sparks = [];
  var sparkCool = "#E3C07A";
  var sparkWarm = "#C0473C";
  var lastT = 0;
  var BURST_MAX = 40;      // 点击光点并存上限
  var SPARK_LIFE = 600;    // 光点寿命（ms）
  var PARALLAX = 32;       // 最近一层雪点的最大视差位移（px）

  // 指针轨迹：光带 + 星尘
  var trail = [];
  var dust = [];
  var trailColor = "#E3C07A";
  var dustColor = "rgba(227, 192, 122, 0.75)";
  var TRAIL_MAX = 24;      // 光带最多保留的采样点
  var TRAIL_STEP = 8;      // 采样最小间距（px）
  var TRAIL_GAP = 24;      // 采样最小间隔（ms）
  var TRAIL_LIFE = 520;    // 光带寿命（ms）
  var DUST_MAX = 30;       // 星尘并存上限
  var DUST_LIFE = 600;     // 星尘寿命（ms）
  var dustFlip = false;

  // 静止烟花
  var fire = [];
  var fireA = "#E3C07A";
  var fireB = "#C0473C";
  var fireC = "#F3EBDC";
  var IDLE_MS = 900;       // 静止多久后开始
  var FIRE_BURST = 20;     // 每轮粒子数
  var FIRE_MAX = 120;      // 同屏上限
  var FIRE_LIFE = 900;     // 单粒寿命
  var MAX_ROUNDS = 3;      // 连续轮数上限
  var idle = { rounds: 0, nextAt: 0 };

  // 三档质量：按视口宽度、省流模式、CPU 核数在运行时选择
  var QUALITY = {
    high: { snow: 64, glow: 8, trail: true,  dust: true,  burst: 16, fire: true,  period: 2600 },
    mid:  { snow: 36, glow: 4, trail: false, dust: true,  burst: 12, fire: true,  period: 4000 },
    low:  { snow: 20, glow: 0, trail: false, dust: false, burst: 8,  fire: false, period: 0 }
  };
  var profile = QUALITY.high;
  var DPR_CAP = 2;

  function pickQuality() {
    var save = navigator.connection && navigator.connection.saveData;
    var cores = navigator.hardwareConcurrency || 8;
    if (save || W < 600) return "low";
    if (W < 900 || cores <= 2) return "mid";
    return "high";
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function density() {
    return profile.snow;
  }

  function isFrost() {
    return document.documentElement.getAttribute("data-theme") === "frost";
  }

  // 雪点颜色读自主题变量，主题里改色不需要动 JS
  function readColor() {
    var v = getComputedStyle(document.documentElement).getPropertyValue("--snow");
    return v ? v.trim() : snowColor;
  }

  // 迸散光点配色同样读自主题变量
  function readSparks() {
    var cs = getComputedStyle(document.documentElement);
    var cool = cs.getPropertyValue("--spark-cool").trim();
    var warm = cs.getPropertyValue("--spark-warm").trim();
    var tr = cs.getPropertyValue("--trail").trim();
    var du = cs.getPropertyValue("--dust").trim();
    var fa = cs.getPropertyValue("--fire-a").trim();
    var fb = cs.getPropertyValue("--fire-b").trim();
    var fc = cs.getPropertyValue("--fire-c").trim();
    if (cool) { sparkCool = cool; goldColor = cool; }
    if (warm) sparkWarm = warm;
    if (tr) trailColor = tr;
    if (du) dustColor = du;
    if (fa) fireA = fa;
    if (fb) fireB = fb;
    if (fc) fireC = fc;
  }

  // 指针移动：更新视差目标；按距离与时间双阈值记一个光带点，并撒星尘
  function onPointerMove(e) {
    if (!W || !H) return;
    pointer.visible = true;
    pointer.tx = (e.clientX / W) * 2 - 1;
    pointer.ty = (e.clientY / H) * 2 - 1;
    pointer.rawX = e.clientX;
    pointer.rawY = e.clientY;

    var now = performance.now();
    pointer.movedAt = now;
    // 一有移动就重置静止烟花的轮数
    idle.rounds = 0;
    idle.nextAt = 0;

    var dx = e.clientX - pointer.lastX;
    var dy = e.clientY - pointer.lastY;
    if (
      trail.length &&
      (Math.abs(dx) < TRAIL_STEP && Math.abs(dy) < TRAIL_STEP)
    ) return;
    if (trail.length && now - trail[trail.length - 1].t < TRAIL_GAP) return;

    pointer.lastX = e.clientX;
    pointer.lastY = e.clientY;
    trail.push({ x: e.clientX, y: e.clientY, t: now });
    if (trail.length > TRAIL_MAX) trail.shift();

    // 隔点撒一颗星尘，避免每帧都新增
    dustFlip = !dustFlip;
    if (profile.dust && dustFlip && dust.length < DUST_MAX) {
      dust.push({
        x: e.clientX + rand(-6, 6),
        y: e.clientY + rand(-6, 6),
        vx: rand(-0.25, 0.25),
        vy: rand(-0.3, 0.1),
        r: rand(0.8, 1.6),
        life: DUST_LIFE
      });
    }
  }

  function onPointerLeave() {
    pointer.visible = false;
    trail.length = 0;
  }

  // 点击：以点击位置为圆心迸散一次，超过并存上限则不再新增
  function onClick(e) {
    for (var i = 0; i < profile.burst; i++) {
      if (sparks.length >= BURST_MAX) break;
      var angle = (Math.PI * 2 * i) / profile.burst + rand(-0.2, 0.2);
      var speed = rand(0.8, 2.2);
      sparks.push({
        x: e.clientX,
        y: e.clientY,
        vx: Math.cos(angle) * speed * 3,
        vy: Math.sin(angle) * speed * 3 - 0.4,
        r: rand(0.6, 1.6),
        life: SPARK_LIFE,
        color: i % 3 === 0 ? sparkWarm : sparkCool
      });
    }
  }

  // 静止烟花：三色混合，径向初速 + 轻微重力
  function launch(x, y) {
    for (var i = 0; i < FIRE_BURST; i++) {
      if (fire.length >= FIRE_MAX) break;
      var angle = (Math.PI * 2 * i) / FIRE_BURST + rand(-0.12, 0.12);
      var speed = rand(1.6, 4.2);
      fire.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: rand(0.8, 1.8),
        life: FIRE_LIFE,
        color: i % 4 === 0 ? fireB : i % 5 === 0 ? fireC : fireA
      });
    }
  }

  function bind() {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("click", onClick, { passive: true });
  }

  function unbind() {
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerleave", onPointerLeave);
    document.removeEventListener("click", onClick);
  }

  // 播种：r 越大落得越快，用速度差制造纵深感；两成雪点混金，近景少量加光晕
  function seed() {
    var n = density();
    var glows = 0;
    particles.length = 0;
    for (var i = 0; i < n; i++) {
      var r = rand(1.0, 2.6);
      var glow = r > 2.2 && glows < profile.glow;
      if (glow) glows++;
      particles.push({
        x: rand(0, W),
        y: rand(0, H),
        r: r,
        alpha: rand(0.35, 0.7),
        vy: rand(0.18, 0.5) * (0.55 + r / 2.6),
        amp: rand(0.2, 0.55),
        phase: rand(0, Math.PI * 2),
        gold: Math.random() < 0.2,
        glow: glow
      });
    }
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    W = window.innerWidth;
    H = window.innerHeight;
    profile = QUALITY[pickQuality()];
    layer.width = Math.round(W * dpr);
    layer.height = Math.round(H * dpr);
    // 坐标空间直接用 CSS 像素，避免每帧乘除 DPR
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }

  function frame(t) {
    var dt = lastT ? Math.min(t - lastT, 50) : 16;
    lastT = t;

    // 指针位置缓动跟随，视差不会硬跳
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;

    ctx.clearRect(0, 0, W, H);
    var sec = t / 1000;

    ctx.fillStyle = snowColor;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.y += p.vy * (dt / 16);
      if (p.y > H + 2) {
        p.y = -2;
        p.x = rand(0, W);
      }
      // 视差：r 越大（越近）偏移越多；最远一层几乎不动
      var depth = p.r / 2.6;
      var x = p.x + Math.sin(sec * 0.6 + p.phase) * p.amp * 6 + pointer.x * depth * PARALLAX;
      var y = p.y + pointer.y * depth * PARALLAX;

      if (p.glow) {
        ctx.globalAlpha = p.alpha * 0.14;
        ctx.fillStyle = p.gold ? goldColor : snowColor;
        ctx.beginPath();
        ctx.arc(x, y, p.r * 2.6, 0, 6.2832);
        ctx.fill();
      }

      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.gold ? goldColor : snowColor;
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, 6.2832);
      ctx.fill();
    }

    // 点击迸散：短命光点，金 / 朱红点缀
    for (var s = sparks.length - 1; s >= 0; s--) {
      var k = sparks[s];
      k.life -= dt;
      if (k.life <= 0) {
        sparks.splice(s, 1);
        continue;
      }
      k.x += k.vx * (dt / 16);
      k.y += k.vy * (dt / 16);
      k.vx *= 0.96;
      k.vy = k.vy * 0.96 + 0.03;
      ctx.globalAlpha = (k.life / SPARK_LIFE) * 0.9;
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.arc(k.x, k.y, k.r, 0, 6.2832);
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    // ---- 指针光带：逐段渐隐，越旧越细越淡 ----
    while (trail.length && t - trail[0].t > TRAIL_LIFE) trail.shift();
    if (profile.trail && trail.length > 1) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = trailColor;
      for (var i = 1; i < trail.length; i++) {
        var k = 1 - (t - trail[i].t) / TRAIL_LIFE;
        if (k <= 0) continue;
        ctx.globalAlpha = 0.5 * k;
        ctx.lineWidth = 0.4 + 1.8 * k;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
    }

    // ---- 星尘：沿轨迹洒落，缓慢上浮后消散 ----
    for (var d = dust.length - 1; d >= 0; d--) {
      var u = dust[d];
      u.life -= dt;
      if (u.life <= 0) {
        dust.splice(d, 1);
        continue;
      }
      u.x += u.vx;
      u.y += u.vy;
      ctx.globalAlpha = (u.life / DUST_LIFE) * 0.7;
      ctx.fillStyle = dustColor;
      ctx.beginPath();
      ctx.arc(u.x, u.y, u.r, 0, 6.2832);
      ctx.fill();
    }

    // ---- 静止烟花：指针停 900ms 后开一轮，每 2.6s 一轮，最多连续 3 轮 ----
    if (profile.fire && pointer.visible && idle.rounds < MAX_ROUNDS && t - pointer.movedAt > IDLE_MS) {
      if (!idle.nextAt) idle.nextAt = t;
      if (t >= idle.nextAt) {
        launch(pointer.rawX, pointer.rawY - 40);
        idle.rounds++;
        idle.nextAt = t + profile.period;
      }
    }

    if (fire.length) {
      ctx.globalCompositeOperation = "lighter";
      for (var f = fire.length - 1; f >= 0; f--) {
        var w = fire[f];
        w.life -= dt;
        if (w.life <= 0) {
          fire.splice(f, 1);
          continue;
        }
        w.x += w.vx * (dt / 16);
        w.y += w.vy * (dt / 16);
        w.vx *= 0.985;
        w.vy = w.vy * 0.985 + 0.02;
        ctx.globalAlpha = (w.life / FIRE_LIFE) * 0.85;
        ctx.fillStyle = w.color;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (rafId || !ctx) return;
    snowColor = readColor();
    readSparks();
    lastT = 0;
    bind();
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    unbind();
    sparks.length = 0;
    trail.length = 0;
    dust.length = 0;
    fire.length = 0;
    idle.rounds = 0;
    idle.nextAt = 0;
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
