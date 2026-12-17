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
- 雪效：只在「雪夜松林」主题下由 `assets/js/snow.js` 绘制，密度/上限在文件顶部常量；系统开启「减少动态」或页面隐藏时自动停止
- 每日短句：`assets/js/daily-quote.js` 顶部 `quotes` 数组（显示在页脚）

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
                         prose / page / syntax / winter
assets/css/style.scss    CSS 入口（唯一 CSS 入口）
assets/js/               主题切换 + 雪效 + 每日短句
```

