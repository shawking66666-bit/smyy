#!/usr/bin/env python
"""检查运行目录的产物契约。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.tools.check_artifacts import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
