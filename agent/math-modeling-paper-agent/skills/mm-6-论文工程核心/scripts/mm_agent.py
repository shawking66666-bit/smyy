#!/usr/bin/env python
"""Qoder / 命令行入口。将技能根目录加入 sys.path 后转交 agent.runtime.cli。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from agent.runtime.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
