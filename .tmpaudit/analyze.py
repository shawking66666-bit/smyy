# -*- coding: utf-8 -*-
"""分析微网案例 16 个 py 文件的：依赖包、硬编码路径、读写依赖链。"""
import re
import sys
from pathlib import Path

BASE = Path(__file__).parent / "p3"

# 沙箱（Pyodide）里已预置的 wheel（public/python/）
AVAILABLE = {
    "numpy", "pandas", "scipy", "matplotlib", "openpyxl", "PIL", "pillow",
    "sympy", "pulp", "swiglpk", "optlang", "cycler", "dateutil", "pytz",
    "six", "packaging", "pyparsing", "fontTools", "kiwisolver", "et_xmlfile",
}
STDLIB = {
    "os", "sys", "re", "math", "json", "time", "datetime", "itertools",
    "functools", "collections", "random", "csv", "io", "warnings", "copy",
    "urllib", "glob", "pathlib", "statistics", "string", "typing", "dataclasses",
    "html", "textwrap", "decimal", "fractions", "operator", "pickle", "zipfile",
}

IMPORT_RE = re.compile(r"^\s*(?:from\s+([A-Za-z_][\w.]*)\s+import|import\s+([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*))", re.M)
PATH_RE = re.compile(r"""r?["']([A-Za-z]:\\\\?[^"']*?|/[^"']*?\.(?:xlsx|xls|csv|json|txt|png|jpg|mat|dat))["']""")
READ_HINT = ("read_excel", "read_csv", "load(", "open(", "ExcelFile", "read_json", "imread")
WRITE_HINT = ("to_excel", "to_csv", "savefig", "save", "to_json")

files = sorted(BASE.glob("code_*.py"))
report = []

for f in files:
    src = f.read_text(encoding="utf-8", errors="replace")
    mods = set()
    for m in IMPORT_RE.finditer(src):
        raw = m.group(1) or m.group(2) or ""
        for part in raw.split(","):
            top = part.strip().split(".")[0]
            if top:
                mods.add(top)
    third = sorted(m for m in mods if m not in STDLIB and m not in AVAILABLE)
    used = sorted(m for m in mods if m in AVAILABLE)
    paths = {}
    for m in PATH_RE.finditer(src):
        p = m.group(1)
        # 判断这行是读还是写
        line_start = src.rfind("\n", 0, m.start()) + 1
        line = src[line_start:src.find("\n", m.end())]
        kind = "?"
        if any(h in line for h in WRITE_HINT):
            kind = "W"
        elif any(h in line for h in READ_HINT):
            kind = "R"
        paths.setdefault(p, kind)
    report.append((f.name, third, used, paths, len(src.splitlines())))

print("=" * 100)
print(f"{'文件':<14}{'行':>5}  {'沙箱缺的依赖':<28}{'沙箱可用的':<40}")
print("=" * 100)
for name, third, used, paths, lines in report:
    print(f"{name:<14}{lines:>5}  {(','.join(third) or '-'):<28}{(','.join(used) or '-'):<40}")

print("\n" + "=" * 100)
print("硬编码路径（这是跑不起来的直接原因）")
print("=" * 100)
all_paths = {}
for name, third, used, paths, lines in report:
    if not paths:
        continue
    print(f"\n[{name}]")
    for p, kind in paths.items():
        flag = {"R": "读取", "W": "写出", "?": "未知"}[kind]
        print(f"  {flag}  {p}")
        all_paths.setdefault(p, []).append((name, kind))

print("\n" + "=" * 100)
print("跨文件数据依赖（谁写出 → 谁读取）")
print("=" * 100)
# 按文件名尾段匹配：写出 output/2/result2.xlsx，别处读 result2.xlsx
def tail_key(p):
    return Path(p.replace("\\", "/")).name.lower()

writes, reads = {}, {}
for p, users in all_paths.items():
    for name, kind in users:
        if kind == "W":
            writes.setdefault(tail_key(p), []).append(name)
        elif kind == "R":
            reads.setdefault(tail_key(p), []).append(name)

found = False
for key in sorted(set(writes) | set(reads)):
    w, r = writes.get(key, []), reads.get(key, [])
    if w and r:
        found = True
        print(f"  {key:<28} 写出: {','.join(w):<14} → 读取: {','.join(r)}")
    elif w:
        print(f"  {key:<28} 写出: {','.join(w):<14} → （无人读取，可能是最终产物）")
    elif r:
        print(f"  {key:<28} 读取: {','.join(r):<14} → ⚠ 没有任何文件产出它（需外部数据）")
if not found:
    print("  （未能通过文件名建立依赖，需人工确认）")

print("\n" + "=" * 100)
print("汇总")
print("=" * 100)
all_third = sorted({m for _, third, _, _, _ in report for m in third})
print(f"  沙箱缺少的第三方依赖: {', '.join(all_third) if all_third else '无'}")
print(f"  硬编码绝对路径总数: {len(all_paths)}（分布在 {sum(1 for _,_,_,p,_ in report if p)} 个文件）")
print(f"  含不可用依赖的文件: {[n for n,t,_,_,_ in report if t]}")
