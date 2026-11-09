#!/usr/bin/env python
"""提取赛题 PDF 为 Markdown。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.tools.pdf_extract import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
