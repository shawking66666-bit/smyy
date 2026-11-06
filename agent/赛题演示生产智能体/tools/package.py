# -*- coding: utf-8 -*-
"""赛题演示生产智能体 · 分发打包器

把 Agent/ 打成可直接发送的 zip：
  - 排除运行态（runtimes/）、Python 缓存（__pycache__/、*.pyc）、版本库（.git/）与输出目录本身
  - 固定时间戳 + 排序写入，保证同内容包字节可复现
  - 产出清单校验（文件数 / 总大小）与 zip 完整性自检（testzip）
  - 版本号读 manifest.json，产物名：赛题演示生产智能体_v<version>.zip

用法：
  python tools/package.py                # 产出 <Agent 根>/../dist/赛题演示生产智能体_v<version>.zip
  python tools/package.py --out <path>   # 指定输出 zip 路径
"""
import argparse
import json
import os
import sys
import zipfile

AGENT_HOME = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 排除规则：目录名（任意层级）与文件后缀
EXCLUDE_DIRS = {"runtimes", "__pycache__", ".git", "dist", ".vscode", ".trae", ".idea"}
EXCLUDE_SUFFIX = (".pyc", ".pyo")

# 固定时间戳：同内容打包产物字节一致（可复现构建）
FIXED_TIME = (2026, 1, 1, 0, 0, 0)


def collect_files():
    """按确定性顺序收集待打包文件（相对路径，POSIX 分隔符）。"""
    items = []
    for root, dirs, files in os.walk(AGENT_HOME):
        dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS)
        for name in sorted(files):
            if name.endswith(EXCLUDE_SUFFIX):
                continue
            full = os.path.join(root, name)
            rel = os.path.relpath(full, AGENT_HOME).replace(os.sep, "/")
            items.append((rel, full))
    return items


def main():
    ap = argparse.ArgumentParser(description="赛题演示生产智能体 · 分发打包器")
    ap.add_argument("--out", default=None, help="输出 zip 路径（缺省 <Agent 根>/../dist/赛题演示生产智能体_v<version>.zip）")
    args = ap.parse_args()

    with open(os.path.join(AGENT_HOME, "manifest.json"), encoding="utf-8") as f:
        version = json.load(f)["agent"]["version"]

    out = args.out or os.path.join(
        os.path.dirname(AGENT_HOME), "dist", "赛题演示生产智能体_v%s.zip" % version)
    out = os.path.abspath(out)
    os.makedirs(os.path.dirname(out), exist_ok=True)

    items = collect_files()
    if not items:
        sys.exit("✗ 未收集到任何文件，检查排除规则。")

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel, full in items:
            info = zipfile.ZipInfo("赛题演示生产智能体/" + rel, date_time=FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(full, "rb") as f:
                zf.writestr(info, f.read())

    # 完整性自检 + 清单校验
    with zipfile.ZipFile(out) as zf:
        bad = zf.testzip()
        if bad:
            sys.exit("✗ zip 完整性校验失败：%s" % bad)
        names = zf.namelist()
    if len(names) != len(items):
        sys.exit("✗ 清单校验失败：写入 %d 项，读回 %d 项。" % (len(items), len(names)))

    total_src = sum(os.path.getsize(full) for _, full in items)
    print("✓ 打包完成：%s" % out)
    print("  文件数：%d（源总大小 %s，zip 大小 %s）" % (
        len(items), format_size(total_src), format_size(os.path.getsize(out))))
    print("  清单：")
    for rel, full in items:
        print("    %-52s %8s" % (rel, format_size(os.path.getsize(full))))


def format_size(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return "%.1f %s" % (n, unit) if unit != "B" else "%d B" % n
        n /= 1024.0


if __name__ == "__main__":
    main()
