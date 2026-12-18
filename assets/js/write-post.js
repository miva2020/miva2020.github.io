/* ============================================================
   assets/js/write-post.js — /write/ 表单脚本
   作用：把表单内容拼成 _posts 文件名与 front matter，
        生成 GitHub「新建文件」链接（filename + value 查询参数）；
        链接过长时提示改用「复制 Markdown」粘贴。
   读取元素：#write-form 下的标题 / 日期 / 分类 / 标签 / 摘要 / 正文 / 英文短链。
   说明：不依赖任何第三方库，主题无关。
   ============================================================ */
(function () {
  "use strict";

  var REPO = "miva2020/miva2020.github.io";
  var BRANCH = "main";
  var DIR = "_posts";
  // GitHub 对 URL 的实际上限约 8k；留出编码膨胀与查询参数的余量
  var MAX_URL = 7000;

  var form = document.getElementById("write-form");
  if (!form) return;

  var titleEl = document.getElementById("write-title");
  var dateEl = document.getElementById("write-date");
  var slugEl = document.getElementById("write-slug");
  var categoriesEl = document.getElementById("write-categories");
  var tagsEl = document.getElementById("write-tags");
  var summaryEl = document.getElementById("write-summary");
  var bodyEl = document.getElementById("write-body");

  var publishBtn = document.getElementById("write-publish");
  var copyBtn = document.getElementById("write-copy");
  var statusEl = document.getElementById("write-status");
  var filenameEl = document.getElementById("write-filename");
  var urlHintEl = document.getElementById("write-urlhint");
  var outputEl = document.getElementById("write-output");

  var markdown = "";
  var publishUrl = "";

  // ---- 工具函数 ----

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function todayISO() {
    var now = new Date();
    return now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate());
  }

  function splitList(raw) {
    return raw
      .split(/[,，、;；]+/)
      .map(function (item) { return item.trim(); })
      .filter(function (item) { return item !== ""; });
  }

  // 标题/短链 → 文件名片段：小写、仅保留 ASCII 字母数字与连字符
  function asciiSlug(text) {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-+|-+$/g, "");
  }

  // FNV-1a 32 位 → 6 位 base36：同一标题永远得到同一短哈希
  function shortHash(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = (hash * 0x01000193) >>> 0;
    }
    var out = hash.toString(36);
    while (out.length < 6) out = "0" + out;
    return out.slice(-6);
  }

  // JSON 字符串即合法的 YAML 双引号标量，能安全容纳冒号、引号与中文
  function yamlString(text) {
    return JSON.stringify(text);
  }

  function setStatus(message, state) {
    statusEl.textContent = message;
    if (state) {
      statusEl.setAttribute("data-state", state);
    } else {
      statusEl.removeAttribute("data-state");
    }
  }

  // ---- 生成文件名、front matter 与链接 ----

  function build() {
    var title = titleEl.value.trim();
    var date = dateEl.value.trim();
    var categories = splitList(categoriesEl.value);
    var tags = splitList(tagsEl.value);
    var summary = summaryEl.value.trim().replace(/\s*\n\s*/g, " ");
    var body = bodyEl.value.replace(/\s+$/, "");

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayISO();

    var slug = asciiSlug(slugEl.value.trim()) || asciiSlug(title);
    var fallback = false;
    if (!slug) {
      // 中文标题没有英文短链：日期 + 短哈希，保证文件名合法且 URL 不冲突
      slug = shortHash(title || date);
      fallback = true;
    }

    var filename = date + "-" + slug + ".md";

    var lines = [
      "---",
      "layout: post",
      "title: " + yamlString(title),
      // 不写时区：按构建机本地时区算零点，UTC（GitHub Pages）与 +0800（本地）都落在同一天，
      // 永久链接的日期和用户选的日期一致，也不会被 future 规则过滤掉
      "date: " + date + " 00:00:00"
    ];
    if (categories.length) {
      lines.push("categories: [" + categories.map(yamlString).join(", ") + "]");
    }
    if (tags.length) {
      lines.push("tags: [" + tags.map(yamlString).join(", ") + "]");
    }
    if (summary) {
      lines.push("description: " + yamlString(summary));
    }
    lines.push("---", "", body, "");

    markdown = lines.join("\n");

    publishUrl =
      "https://github.com/" + REPO + "/new/" + BRANCH + "/" + DIR +
      "?filename=" + encodeURIComponent(filename) +
      "&value=" + encodeURIComponent(markdown);

    // ---- 回写预览 ----
    filenameEl.textContent = filename;
    outputEl.textContent = markdown;

    var tooLong = publishUrl.length > MAX_URL;
    urlHintEl.textContent =
      "链接长度 " + publishUrl.length + " / " + MAX_URL + " 字符" +
      (tooLong ? "，已超出上限，请复制 Markdown 到 GitHub 粘贴" : "，可以直接打开 GitHub 新建文件页") +
      (fallback ? "；标题里没有可用英文，文件名用了短哈希" : "");

    publishBtn.disabled = tooLong;
    publishBtn.setAttribute("aria-disabled", tooLong ? "true" : "false");
  }

  function validate() {
    // 交给浏览器原生校验：标题、日期、正文为 required
    if (typeof form.reportValidity === "function" && !form.reportValidity()) return false;
    if (!titleEl.value.trim()) {
      setStatus("请先填标题。", "error");
      titleEl.focus();
      return false;
    }
    if (!bodyEl.value.trim()) {
      setStatus("请先填正文。", "error");
      bodyEl.focus();
      return false;
    }
    return true;
  }

  // ---- 复制：优先 Clipboard API，失败退回 execCommand ----

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.top = "-1000px";
      document.body.appendChild(helper);
      helper.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      document.body.removeChild(helper);
      if (ok) resolve();
      else reject(new Error("复制失败"));
    });
  }

  // ---- 事件 ----

  publishBtn.addEventListener("click", function () {
    if (!validate()) return;
    build();
    if (publishUrl.length > MAX_URL) {
      setStatus("链接过长（" + publishUrl.length + " 字符），请改用「复制 Markdown」到 GitHub 粘贴。", "error");
      return;
    }
    window.open(publishUrl, "_blank", "noopener");
    setStatus("已在新标签打开 GitHub 新建文件页，核对内容后点 Commit changes 即可。", "ok");
  });

  copyBtn.addEventListener("click", function () {
    if (!validate()) return;
    build();
    copyText(markdown).then(
      function () {
        setStatus("Markdown 已复制，去 GitHub 新建 _posts/" + filenameEl.textContent + " 粘贴即可。", "ok");
      },
      function () {
        setStatus("复制失败，请手动选中下方「生成结果」里的内容复制。", "error");
      }
    );
  });

  form.addEventListener("input", function () {
    if (!titleEl.value.trim()) {
      filenameEl.textContent = "—";
      outputEl.textContent = "";
      urlHintEl.textContent = "";
      publishBtn.disabled = false;
      publishBtn.setAttribute("aria-disabled", "false");
      return;
    }
    build();
  });

  // 默认日期取访客本地今天（页面是静态的，构建日可能已经过去）
  dateEl.value = todayISO();
  form.addEventListener("submit", function (event) { event.preventDefault(); });
})();
