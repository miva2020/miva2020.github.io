// ============================================================================
// assets/js/theme-switcher.js — 主题切换逻辑
// 作用：
//   1. 读取 document.documentElement 上由 _layouts/default.html 头部内联脚本
//      预先设置好的 data-theme（warm 浅色 / ocean 深色）作为当前主题。
//   2. 绑定 .theme-toggle 按钮点击事件，在两个主题之间切换。
//   3. 用 localStorage（key: blog-theme）持久化用户选择（键名保持不变，兼容老访客）。
//   4. 同步按钮图标与 aria-pressed：warm 显示 ☾（点它进深色），ocean 显示 ☀。
//   5. 同步 <meta name="theme-color">，让浏览器地址栏颜色跟随主题。
//   6. 监听 storage 事件，多标签页同步主题。
// 原生 JS 实现，不依赖 jQuery。
// ============================================================================

(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var root = document.documentElement;
    var btn = document.querySelector(".theme-toggle");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!btn) return;

    // 当前主题：优先读 data-theme，缺省回退 warm
    function current() {
      return root.getAttribute("data-theme") || "warm";
    }

    // 把 CSS 里的 --theme-color 同步到 meta，避免 JS 里再写一份色值
    function syncThemeColor() {
      if (!meta) return;
      var color = getComputedStyle(root).getPropertyValue("--theme-color");
      if (color) meta.setAttribute("content", color.trim());
    }

    // 同步按钮图标 + 无障碍标签
    function syncIcon() {
      var isWarm = current() === "warm";
      btn.textContent = isWarm ? "☾" : "☀";
      btn.setAttribute("aria-pressed", isWarm ? "false" : "true");
      btn.setAttribute(
        "aria-label",
        isWarm ? "切换到深色主题" : "切换到浅色主题"
      );
      btn.setAttribute("title", isWarm ? "当前：奶油暖阳，点击切换深色" : "当前：海盐天空，点击切换浅色");
      syncThemeColor();
    }

    syncIcon();

    // 点击切换主题并持久化
    btn.addEventListener("click", function () {
      var next = current() === "warm" ? "ocean" : "warm";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("blog-theme", next);
      } catch (e) {
        // 隐私模式 / 禁用 localStorage 时静默忽略
      }
      syncIcon();
    });

    // 多标签页同步：其他标签修改 blog-theme 时同步本页
    window.addEventListener("storage", function (e) {
      if (e.key === "blog-theme" && e.newValue) {
        root.setAttribute("data-theme", e.newValue);
        syncIcon();
      }
    });
  });
})();
