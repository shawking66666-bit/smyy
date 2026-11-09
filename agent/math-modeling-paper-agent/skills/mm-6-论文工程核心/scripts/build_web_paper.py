#!/usr/bin/env python
"""将精简网页稿 Markdown 构建为单文件 HTML（图表内联，离线可读）。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.tools.build_web_paper import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
