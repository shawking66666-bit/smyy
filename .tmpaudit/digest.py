# -*- coding: utf-8 -*-
"""给 16 个文件各取一份「职责摘要」：头部注释、读写文件、print 的语义。"""
import re
from pathlib import Path

BASE = Path(__file__).parent / "p3"

for f in sorted(BASE.glob("code_*.py")):
    src = f.read_text(encoding="utf-8", errors="replace")
    lines = src.splitlines()

    # 头部注释块（前 30 行里的 # 注释）
    head = [l.strip() for l in lines[:30] if l.strip().startswith("#")]
    head = [h for h in head if not set(h) <= set("#=-─ ")][:4]

    # 读写的 xlsx/json/pkl
    files = sorted({m.group(0).replace("\\\\", "\\").split("\\")[-1]
                    for m in re.finditer(r"[\w\u4e00-\u9fa5.\-]+\.(?:xlsx|xls|csv|json|pkl)", src)})

    # 写出的文件（to_excel / savefig 附近）
    writes = sorted({m.group(1) for m in re.finditer(
        r'(?:to_excel|savefig|to_csv)\(\s*[rf]?["\']([^"\']+)["\']', src)})

    print(f"\n{'='*90}\n{f.name}  ({len(lines)} 行)")
    for h in head:
        print("  " + h)
    print("  涉及文件:", ", ".join(files[:10]) if files else "-")
    if writes:
        print("  显式写出:", ", ".join(writes[:8]))

    # 关键 print / 标题
    prints = [m.group(1).strip() for m in re.finditer(r'print\(\s*f?["\']([^"\']{4,60})["\']', src)][:5]
    if prints:
        print("  输出:", " | ".join(prints))
