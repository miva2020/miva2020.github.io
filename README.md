# 我的技术笔记

个人技术博客，基于 Jekyll 3.9 + GitHub Pages，带「奶油暖阳」（浅色）和「海盐天空」（深色）双主题切换。
首页为个人工作台结构：Hero + 数字条 → 正在做 → 精选项目 → 成长轨迹 → 最新文章。

## 本地预览

需要 Ruby + Jekyll 3.9：

```bash
gem install jekyll -v 3.9.3
gem install jekyll-feed jekyll-seo-tag
jekyll serve
```

浏览器访问 <http://127.0.0.1:4000>

## 部署到 GitHub Pages

1. 新建仓库，命名为 `username.github.io`（`username` 替换为你的 GitHub 用户名）。
2. 将本目录所有文件 push 到 `main` 分支根目录。
3. 仓库 **Settings → Pages → Source** 选择 `Deploy from a branch` → 分支 `main` → 目录 `/(root)` → Save。
4. 等待 1–2 分钟，访问 <https://username.github.io> 即可看到首页。

## 自定义

内容都在 `_data/` 下，改数据不需要动模板：

- 个人信息、起算年、签名、关于页正文与技能：`_data/profile.yml`（数字条的年限由 `since` 派生）
- 正在做：`_data/now.yml`
- 精选项目：`_data/projects.yml`（`featured: true` 才进首页，`order` 控制顺序）
- 成长轨迹：`_data/growth.yml`（首页只显示前 3 条）
- 顶部导航：`_data/navigation.yml`（指向四个独立页面，`url` 必须带尾斜杠）
- 站点标题、SEO、永久链接：`_config.yml`
- 新建文章：`_posts/YYYY-MM-DD-标题.md`（自动套用 `_layouts/post.html`）
- 主题颜色：`_sass/theme-warm.scss`（奶油暖阳）、`_sass/theme-ocean.scss`（海盐天空）、`_sass/theme-frost.scss`（雪夜松林·冬季限定）；字号/间距/动效：`_sass/tokens.scss`
- 雪效与光标特效：只在「雪夜松林」主题下由 `assets/js/winter.js` 绘制——飘雪、鼠标光带与星尘、点击迸散、指针静止后的烟花；场景装饰（圣诞树 / 驯鹿）在 `_includes/winter-scene.html` 与 `_sass/winter-scene.scss`
- 效果强度：`winter.js` 顶部 `QUALITY` 三档（high / mid / low）控制密度与开关，`theme-frost.scss` 的 `--scene-opacity` 控制场景层浓淡；系统开启「减少动态」、页面隐藏、`saveData` 或小屏时自动降级
- 每日短句：`assets/js/daily-quote.js` 顶部 `quotes` 数组（显示在页脚）
- 粒子舞台（雪夜松林专属）：`assets/stage/` 下的 WebGL 场景，见下一节

## 粒子舞台（雪夜松林专属）

「雪夜松林」主题下首页会加载一层 WebGL 粒子舞台：螺旋光带圣诞树 + 锥体金尘 + 树顶四芒星、粒子星系盘（同心椭圆环 + 双旋臂）、背景星场与斜向流星，并带 HDR 后处理（bloom、体积光、圆盘景深、ACES、暗角、颗粒）。鼠标移动会推开附近粒子，点击迸散，指针静止 4 秒后会有安静的烟花。

- **只在 frost 主题加载**：`boot.js` 检测主题、WebGL2、`saveData`、视口宽度与 CPU 核数后才 `import()` 场景，其他主题零成本。
- **三档**：`assets/stage/quality.js` 的 `high / mid / low` 决定粒子数与 DPR；帧时间看门狗连续两个 2 秒窗口低于 48fps 会自动降一档，`low` 仍不达标则整层回落到原有 SVG 场景。
- **降级路径**：`prefers-reduced-motion` 只渲染一帧；页面隐藏或滚出视口暂停循环；无 WebGL2 / `saveData` / 视口 < 1024 直接用 SVG 场景，不会出现空白。
- **调试参数**：`?stage=perf` 左下角实时面板（档位、帧率、粒子数、DPR）；`?stage=off` 强制关闭；`?stage=force` 跳过能力检测与看门狗，仅本地预览用。
- **调节入口**：粒子规模与自转速度在 `quality.js`，树形与配色在 `tree.js`，星系盘在 `galaxy.js`，星空流星在 `sky.js`，后处理强度在 `post.js` 的 `finalMat.uniforms`。
- **依赖**：`assets/vendor/three-stage.r171.min.js` 是仓库内自托管的 Three.js（ESM），不引入构建链，也不需要 npm。
- **边界**：舞台画布 z-index 0、正文 1、2D 雪效 2，辉光永远在文字之下；画布在 50%–63% 视口高处渐隐，不压正文。正文对比度实测 14.07:1，次要文字 7.80:1。

## 文件结构

```
_config.yml              站点配置（含 _posts 默认 layout）
index.html               首页（组装六段 includes）
projects/ growth/ writing/ about/
                         四个独立页面（均使用 _layouts/page.html）
_layouts/default.html    全站布局
_layouts/post.html       文章页布局
_layouts/page.html       独立页面布局
_includes/               hero / stats / now / growth / posts-preview / projects-preview /
                         project-item / growth-item / post-item / section-head / header / footer
_data/                   profile / now / projects / growth / navigation
_posts/                  文章
_sass/                   tokens / theme-warm / theme-ocean / theme-frost / main / cards /
                         prose / page / syntax / winter / winter-scene / winter-stage
assets/css/style.scss    CSS 入口（唯一 CSS 入口）
assets/js/               主题切换 + 雪效与光标特效 + 每日短句
assets/stage/            粒子舞台：boot / scene / tree / galaxy / sky / interact / post / quality
assets/vendor/           自托管的 Three.js（粒子舞台专用，懒加载）
```

