#!/usr/bin/env python
"""画像附件并生成数据字典。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.tools.data_profile import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
