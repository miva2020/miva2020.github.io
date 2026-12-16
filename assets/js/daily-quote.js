// ============================================================================
// assets/js/daily-quote.js — 每日短句（页脚一行）
// 作用：
//   1. 内置预设短句数组。
//   2. 用「今天是当年第几天」对数组长度取模，每天固定一句，刷新不变。
//   3. 把短句写入页脚 .footer-quote-text。
// 说明：短句已从独立区块降级为页脚一行，因此不再渲染日期。
// 原生 JS 实现，不依赖 jQuery。
// ============================================================================

(function () {
  "use strict";

  // 预设短句（可按需扩充，索引自动循环）
  var quotes = [
    "今天也是值得记录的一天 ✨",
    "慢慢来，比较快",
    "代码写累了，喝口水吧 💧",
    "每一个 bug 都是藏在礼物盒里的老师",
    "你已经比昨天的自己强了"
  ];

  // 按日期取一句：用今年第几天对数组取模，保证当天固定
  function pickQuote() {
    var now = new Date();
    var start = new Date(now.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((now - start) / 86400000);
    return quotes[dayOfYear % quotes.length];
  }

  document.addEventListener("DOMContentLoaded", function () {
    var target = document.querySelector(".footer-quote-text");
    if (target) target.textContent = pickQuote();
  });
})();
