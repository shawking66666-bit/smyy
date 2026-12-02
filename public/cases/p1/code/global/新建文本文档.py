import os
import sys
from pathlib import Path

print("Python:", sys.version)
print("UID:", os.geteuid())
print("工作目录:", Path.cwd())

Path("output").mkdir(exist_ok=True)
Path("output/245测试.txt").write_text(
    "245 Jupyter 网页执行成功",
    encoding="utf-8"
)
print("产物已生成")