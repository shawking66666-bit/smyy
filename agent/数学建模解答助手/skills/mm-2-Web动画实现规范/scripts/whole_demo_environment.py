"""Read-only runtime capability report; never installs or rewrites host settings."""
import importlib.util
import json
import os
from pathlib import Path
import platform
import shutil
import sys

if __name__ == "__main__":
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
    assets = Path(__file__).resolve().parents[1] / "assets/whole-problem"
    report = {"python": platform.python_version(), "python_ok": sys.version_info >= (3, 10),
              "playwright": importlib.util.find_spec("playwright") is not None,
              "node": shutil.which("node") is not None,
              "explicit_browser": bool(os.environ.get("S2_BROWSER_EXECUTABLE")),
              "bundled_three": (assets / "vendor/three-r128.min.js").is_file(),
              "build_requires": "Python 3.10+ standard library only",
              "browser_requires": "Playwright and an installed Chromium, or an explicitly injected browser executable",
              "note": "环境检测不代表浏览器或视觉已通过。浏览器实际启动结果以 whole_demo_browser.py 为准。"}
    print(json.dumps(report, ensure_ascii=False))
