#!/usr/bin/env python
"""将论文 Markdown 导出为 PDF（Edge/Chrome 无头打印 + PyMuPDF 页码）。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.tools.md_to_pdf import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())