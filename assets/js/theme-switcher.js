// ============================================================================
// assets/js/theme-switcher.js — 主题切换逻辑
// 作用：
//   1. 读取 document.documentElement 上由 _layouts/default.html 头部内联脚本
//      预先设置好的 data-theme 作为当前主题（warm / ocean / frost）。
//   2. 绑定 .theme-toggle 按钮点击事件，按 ORDER 顺序循环三套主题。
//   3. 用 localStorage（key: blog-theme）持久化用户选择（键名保持不变，兼容老访客）。
//   4. 同步按钮图标与 aria-pressed：warm ☀ / ocean ☾ / frost ❄。
//   5. 同步 <meta name="theme-color">，让浏览器地址栏颜色跟随主题。
//   6. 广播 themechange 自定义事件，供 assets/js/snow.js 启停雪效。
//   7. 监听 storage 事件，多标签页同步主题。
// 原生 JS 实现，不依赖 jQuery。
// ============================================================================

(function () {
  "use strict";

  // 循环顺序：奶油暖阳 → 海盐天空 → 雪夜松林 → 回到奶油暖阳
  var ORDER = ["warm", "ocean", "frost"];
  var GLYPH = { warm: "☀", ocean: "☾", frost: "❄" };
  var NAME = { warm: "奶油暖阳", ocean: "海盐天空", frost: "雪夜松林" };

  document.addEventListener("DOMContentLoaded", function () {
    var root = document.documentElement;
    var btn = document.querySelector(".theme-toggle");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!btn) return;

    // 当前主题：data-theme 合法才采用，否则回退 warm
    function current() {
      var t = root.getAttribute("data-theme");
      return ORDER.indexOf(t) === -1 ? "warm" : t;
    }

    // 按 ORDER 取下一个主题
    function next(t) {
      return ORDER[(ORDER.indexOf(t) + 1) % ORDER.length];
    }

    // 把 CSS 里的 --theme-color 同步到 meta，避免 JS 里再写一份色值
    function syncThemeColor() {
      if (!meta) return;
      var color = getComputedStyle(root).getPropertyValue("--theme-color");
      if (color) meta.setAttribute("content", color.trim());
    }

    // 同步按钮图标 + 无障碍标签（标签直接说明「当前」与「点击后」）
    function syncIcon() {
      var cur = current();
      var nxt = next(cur);
      btn.textContent = GLYPH[cur];
      btn.setAttribute("aria-pressed", cur === "warm" ? "false" : "true");
      btn.setAttribute("aria-label", "当前：" + NAME[cur] + "，点击切换到" + NAME[nxt]);
      btn.setAttribute("title", "当前：" + NAME[cur] + "，点击切换到" + NAME[nxt]);
      syncThemeColor();
    }

    // 应用主题；persist 为 true 时写入 localStorage
    function apply(t, persist) {
      root.setAttribute("data-theme", t);
      if (persist) {
        try {
          localStorage.setItem("blog-theme", t);
        } catch (e) {
          // 隐私模式 / 禁用 localStorage 时静默忽略
        }
      }
      syncIcon();
      document.dispatchEvent(
        new CustomEvent("themechange", { detail: { theme: t } })
      );
    }

    syncIcon();

    // 点击循环切换主题并持久化
    btn.addEventListener("click", function () {
      apply(next(current()), true);
    });

    // 多标签页同步：其他标签修改 blog-theme 时同步本页（脏值直接忽略）
    window.addEventListener("storage", function (e) {
      if (e.key === "blog-theme" && ORDER.indexOf(e.newValue) !== -1) {
        apply(e.newValue, false);
      }
    });
  });
})();
