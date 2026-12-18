#!/usr/bin/env python3
# ============================================================================
# .github/scripts/issue_to_post.py — 把带 post 标签的 issue 解析成 _posts 文章
#
# 输入（环境变量）：
#   ISSUE_BODY     issue 正文，由 .github/ISSUE_TEMPLATE/post.yml 生成
#   ISSUE_NUMBER   issue 编号，用于短哈希兜底，保证文件名唯一
#   SITE_URL       站点根地址，默认 https://miva2020.github.io
#
# 输出（写入 $GITHUB_OUTPUT）：
#   filename  生成的文章文件名，如 2026-12-18-a1b2c3.md
#   title     文章标题（单行，供提交信息使用）
#   url       文章的永久链接
#   error     非空表示解析失败，原因写在里面
#
# 规则：
#   - 字段渲染为 "### 字段名" + 内容；正文之后的 ### 小标题都算正文。
#   - 图片保留 issue 里的 GitHub 附件地址，不下载、不改写。
#   - 文件名 slug：手工英文短链 > 标题里的 ASCII 片段 > 标题+issue 号的短哈希。
#   - 日期必须合法且不晚于今天（未来日期的文章 Jekyll 不会生成）。
# ============================================================================

import hashlib
import json
import os
import re
import sys
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

HEADING = re.compile(r"^###\s+(.+?)\s*$")
FIELDS = {
    "标题": "title",
    "日期": "date",
    "分类": "categories",
    "标签": "tags",
    "摘要": "summary",
    "正文": "body",
    "英文短链": "slug",
}
NO_RESPONSE = {"_No response_", "_没有回应_"}
POSTS_DIR = Path("_posts")


def clean(value):
    """去掉首尾空白，并把表单的“未填写”占位当成空字符串。"""
    text = (value or "").strip()
    return "" if text in NO_RESPONSE else text


def parse_fields(body):
    fields = {}
    current = None
    buf = []
    in_body = False

    def flush():
        if current:
            fields[current] = clean("\n".join(buf))

    for line in body.splitlines():
        if not in_body:
            match = HEADING.match(line)
            if match and match.group(1) in FIELDS:
                flush()
                current = FIELDS[match.group(1)]
                # 正文之后全部算正文，允许正文里出现 ### 小标题
                in_body = current == "body"
                buf = []
                continue
        if current:
            buf.append(line)
    flush()
    return fields


def split_list(raw):
    items = re.split(r"[,，、;；\n]+", raw or "")
    return [item.strip() for item in items if item.strip()]


def ascii_slug(text):
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return slug[:60].strip("-")


def yaml_string(text):
    """JSON 字符串就是合法的 YAML 双引号标量，能安全容纳冒号、引号与中文。"""
    return json.dumps(text, ensure_ascii=False)


def emit(key, value):
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as handle:
        handle.write(f"{key}={value}\n")


def fail(reason):
    print(f"解析失败：{reason}", file=sys.stderr)
    emit("error", reason)
    sys.exit(0)


def main():
    body = os.environ.get("ISSUE_BODY", "")
    issue_number = os.environ.get("ISSUE_NUMBER", "0")
    site_url = os.environ.get("SITE_URL", "https://miva2020.github.io").rstrip("/")

    if not body.strip():
        fail("issue 正文是空的，请按模板填写「标题 / 日期 / 正文」后再试。")

    fields = parse_fields(body)

    title = " ".join((fields.get("title") or "").split())
    if not title:
        fail("缺少「标题」段落，请按模板补上 `### 标题` 和内容。")

    post_body = (fields.get("body") or "").strip()
    if not post_body:
        fail("缺少「正文」段落，请按模板补上 `### 正文` 和内容。")

    raw_date = clean(fields.get("date"))
    try:
        post_date = date.fromisoformat(raw_date)
    except ValueError:
        fail(f"日期「{raw_date}」格式不对，应为 YYYY-MM-DD。")

    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    if post_date > today:
        fail(f"日期 {post_date.isoformat()} 晚于今天 {today.isoformat()}，未来日期的文章 Jekyll 不会生成。")

    slug = ascii_slug(clean(fields.get("slug"))) or ascii_slug(title)
    if not slug:
        # 中文标题没有英文短链：日期 + 短哈希兜底，文件名合法且 URL 不冲突
        slug = hashlib.sha1(f"{title}#{issue_number}".encode("utf-8")).hexdigest()[:6]

    filename = f"{post_date.isoformat()}-{slug}.md"

    lines = [
        "---",
        "layout: post",
        f"title: {yaml_string(title)}",
        # 不写时区：按构建机本地时区算零点，UTC（GitHub Pages）与 +0800（本地）都落在同一天，
        # 永久链接的日期和 issue 里填的日期一致，也不会被 future 规则过滤掉
        f"date: {post_date.isoformat()} 00:00:00",
    ]
    categories = split_list(clean(fields.get("categories")))
    if categories:
        lines.append("categories: [" + ", ".join(yaml_string(item) for item in categories) + "]")
    tags = split_list(clean(fields.get("tags")))
    if tags:
        lines.append("tags: [" + ", ".join(yaml_string(item) for item in tags) + "]")
    summary = " ".join((fields.get("summary") or "").split())
    if summary:
        lines.append(f"description: {yaml_string(summary)}")
    lines.extend(["---", "", post_body, ""])

    content = "\n".join(lines)

    POSTS_DIR.mkdir(parents=True, exist_ok=True)
    target = POSTS_DIR / filename
    if target.exists() and target.read_text(encoding="utf-8") == content:
        print(f"{filename} 内容未变化，跳过写入")
    else:
        target.write_text(content, encoding="utf-8")
        print(f"已写入 {filename}")

    article_url = f"{site_url}/{post_date:%Y/%m/%d}/{slug}/"

    emit("error", "")
    emit("filename", filename)
    emit("title", title)
    emit("url", article_url)


if __name__ == "__main__":
    main()
